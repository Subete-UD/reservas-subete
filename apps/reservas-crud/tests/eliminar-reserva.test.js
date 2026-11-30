process.env.DATABASE_URL = "postgresql://usuario:clave-secreta@127.0.0.1:5432/reservas_prueba";
process.env.GATEWAY_INTERNAL_SECRET = "secreto-prueba";

const request = require("supertest");
const { Reserva } = require("../dist/models/Reserva");
const app = require("../dist/app").default;

const SECRETO = "secreto-prueba";

function instanciaReserva(estado = "pendiente") {
  return Reserva.build({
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
}

describe("DELETE /reservas/:id", () => {
  afterEach(() => jest.restoreAllMocks());

  test("elimina una reserva pendiente y devuelve 204 sin cuerpo", async () => {
    jest.spyOn(Reserva, "findByPk").mockResolvedValue(instanciaReserva());
    const destroy = jest.spyOn(Reserva, "destroy").mockResolvedValue(1);

    const res = await request(app)
      .delete("/reservas/res-1")
      .set("x-gateway-secret", SECRETO)
      .expect(204);

    expect(res.text).toBe("");
    expect(destroy).toHaveBeenCalledWith({ where: { id: "res-1", estado: "pendiente" } });
  });

  test("devuelve 404 si la reserva no existe", async () => {
    jest.spyOn(Reserva, "findByPk").mockResolvedValue(null);

    const res = await request(app)
      .delete("/reservas/inexistente")
      .set("x-gateway-secret", SECRETO)
      .expect(404);

    expect(res.body.codigo).toBe("recurso_no_encontrado");
  });

  test.each(["confirmada", "cancelada", "completada"])("devuelve 409 para estado %s", async (estado) => {
    jest.spyOn(Reserva, "findByPk").mockResolvedValue(instanciaReserva(estado));
    const destroy = jest.spyOn(Reserva, "destroy");

    const res = await request(app)
      .delete("/reservas/res-1")
      .set("x-gateway-secret", SECRETO)
      .expect(409);

    expect(res.body.codigo).toBe("reserva_no_pendiente");
    expect(destroy).not.toHaveBeenCalled();
  });
});
