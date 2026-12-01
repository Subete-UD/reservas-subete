const { randomUUID } = require("node:crypto");
const request = require("supertest");

const conexion = process.env.RESERVAS_OPERACIONES_TEST_URL;
if (conexion) {
  const url = new URL(conexion);
  if (url.hostname !== "127.0.0.1" || !url.pathname.endsWith("_test")) {
    throw new Error("Las pruebas de operaciones requieren PostgreSQL aislado en 127.0.0.1 y una base _test.");
  }
  process.env.DATABASE_URL = conexion;
  process.env.GATEWAY_INTERNAL_SECRET = "secreto-prueba-operaciones";
}

const pruebasPostgres = conexion ? describe : describe.skip;
pruebasPostgres("Operaciones internas con PostgreSQL", () => {
  let app;
  let sequelize;
  const cabecera = "secreto-prueba-operaciones";
  const confirmar = (datos) => request(app).post("/reservas/confirmadas")
    .set("x-gateway-secret", cabecera).send(datos);
  const cancelar = (id, datos) => request(app).post(`/reservas/${id}/cancelaciones`)
    .set("x-gateway-secret", cabecera).send(datos);
  const consultar = (operacion) => request(app).get(`/reservas/operaciones/${operacion}`)
    .set("x-gateway-secret", cabecera);

  function datosReserva() {
    return {
      ruta_id: randomUUID(), pasajero_id: "pasajero-prueba", conductor_id: "conductor-prueba",
      cupos: 1, abordaje: "Campus", descenso: "Parque", costo: 30.5, idOperacion: randomUUID()
    };
  }

  beforeAll(() => {
    app = require("../dist/app").default;
    ({ sequelize } = require("../dist/config/database"));
  });

  afterAll(async () => {
    await sequelize.close();
  });

  test("serializa confirmaciones concurrentes y devuelve la misma reserva", async () => {
    const datos = datosReserva();
    const respuestas = await Promise.all([confirmar(datos), confirmar(datos)]);
    expect(respuestas.map(({ status }) => status).sort()).toEqual([200, 201]);
    expect(respuestas[0].body.id).toBe(respuestas[1].body.id);
    const duplicada = await confirmar({ ...datos, idOperacion: randomUUID() }).expect(409);
    expect(duplicada.body.codigo).toBe("reserva_activa_duplicada");
    const conflicto = await confirmar({ ...datos, costo: 30.51 }).expect(409);
    expect(conflicto.body.codigo).toBe("conflicto_idempotencia");
  });

  test("conserva el estado y la penalización al repetir una cancelación", async () => {
    const datos = datosReserva();
    const confirmada = await confirmar(datos).expect(201);
    const id = confirmada.body.id;
    const operacion = { idOperacion: randomUUID(), penalizacion: 15.25 };
    const respuestas = await Promise.all([cancelar(id, operacion), cancelar(id, operacion)]);
    for (const respuesta of respuestas) {
      expect(respuesta.status).toBe(200);
      expect(respuesta.body).toMatchObject({ estado: "cancelada", penalizacion: 15.25, cuposDescontados: 1 });
    }
    expect(respuestas[0].body.actualizado_en).toBe(respuestas[1].body.actualizado_en);
    const conflicto = await cancelar(id, { ...operacion, penalizacion: 10 }).expect(409);
    expect(conflicto.body.codigo).toBe("conflicto_idempotencia");
    await cancelar(id, { idOperacion: randomUUID(), penalizacion: 10 }).expect(409);
    const consultada = await consultar(datos.idOperacion).expect(200);
    expect(respuestas[0].body).toEqual({ ...consultada.body, cuposDescontados: 1 });
    await consultar(randomUUID()).expect(404);
  });

  test("una alta pendiente promovida por PATCH no acredita cupos descontados", async () => {
    const { idOperacion, ...datos } = datosReserva();
    const pendiente = await request(app).post("/reservas")
      .set("x-gateway-secret", cabecera).send(datos).expect(201);
    const id = pendiente.body.id;
    await request(app).patch(`/reservas/${id}/estado`)
      .set("x-gateway-secret", cabecera).send({ estado: "confirmada" }).expect(200);
    const resultado = await cancelar(id, { idOperacion, penalizacion: 0 }).expect(200);
    expect(resultado.body.cuposDescontados).toBe(0);
  });

  test("exige la cabecera y valida los UUID antes de escribir", async () => {
    await request(app).post("/reservas/confirmadas").send(datosReserva()).expect(401);
    await confirmar({ ...datosReserva(), idOperacion: "incorrecto" }).expect(400);
    await cancelar(randomUUID(), { idOperacion: randomUUID(), penalizacion: 0 }).expect(404);
  });
});
