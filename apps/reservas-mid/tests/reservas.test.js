const request = require("supertest");
const { createApp, default: appSinSimuladores } = require("../dist/app");
const { crearServiciosReservasSimulados } = require("../dist/config/servicios");
const app = createApp(undefined, crearServiciosReservasSimulados());

const secret = "secreto-ficticio-de-pruebas";
let consecutivo = 0;

function rutaUnica() {
  consecutivo += 1;
  return `ruta-prueba-${consecutivo}`;
}

function solicitudValida(overrides = {}) {
  return {
    rutaId: rutaUnica(),
    pasajeroId: `pasajero-${consecutivo}`,
    cupos: 2,
    abordaje: "Plaza Central",
    descenso: "Universidad",
    ...overrides
  };
}

function crearReserva(solicitud) {
  return request(app)
    .post("/reservas/reservar-cupo")
    .set("x-gateway-secret", secret)
    .send(solicitud);
}

describe("Rutas MID de reservas", () => {
  const secretoOriginal = process.env.GATEWAY_INTERNAL_SECRET;

  beforeAll(() => {
    process.env.GATEWAY_INTERNAL_SECRET = secret;
  });

  afterAll(() => {
    if (secretoOriginal === undefined) {
      delete process.env.GATEWAY_INTERNAL_SECRET;
    } else {
      process.env.GATEWAY_INTERNAL_SECRET = secretoOriginal;
    }
  });

  test("el arranque normal rechaza operaciones válidas sin servicios reales", async () => {
    const reserva = await request(appSinSimuladores)
      .post("/reservas/reservar-cupo")
      .set("x-gateway-secret", secret)
      .send(solicitudValida())
      .expect(503);
    const cancelacion = await request(appSinSimuladores)
      .post("/reservas/res-1/cancelar")
      .set("x-gateway-secret", secret)
      .expect(503);
    expect(reserva.body.codigo).toBe("servicio_no_disponible");
    expect(cancelacion.body.codigo).toBe("servicio_no_disponible");
  });

  test("reserva cupos con la estructura de respuesta acordada", async () => {
    const respuesta = await crearReserva(solicitudValida()).expect(201);

    expect(respuesta.body).toEqual({
      mensaje: "Reserva confirmada correctamente.",
      reserva: expect.objectContaining({
        id: expect.any(String),
        ruta_id: expect.any(String),
        pasajero_id: expect.any(String),
        cupos: 2,
        abordaje: "Plaza Central",
        descenso: "Universidad",
        costo: 4000,
        estado: "confirmada",
        penalizacion: 0
      }),
      desgloseCosto: {
        precioTotalRuta: 12_000,
        distanciaTramo: 5.56,
        distanciaTotal: 5.56,
        cuposTotales: 6,
        cuposReservados: 2,
        costoCalculado: 4000,
        metodoDistancia: "longitud_trazado_completo"
      }
    });
  });

  test("rechaza una reserva duplicada del mismo pasajero en la misma ruta", async () => {
    const solicitud = solicitudValida();
    await crearReserva(solicitud).expect(201);

    const respuesta = await crearReserva(solicitud).expect(409);

    expect(respuesta.body).toEqual({
      codigo: "reserva_duplicada",
      mensaje: "El pasajero ya tiene una reserva activa en la ruta.",
      detalle: {}
    });
  });

  test("devuelve 400 con errores por campo cuando el cuerpo es inválido", async () => {
    const respuesta = await crearReserva(solicitudValida({
      cupos: 0,
      abordaje: ""
    })).expect(400);

    expect(respuesta.body.codigo).toBe("solicitud_invalida");
    expect(respuesta.body.detalle.origen).toBe("body");
    expect(respuesta.body.detalle.errores).toEqual(expect.arrayContaining([
      expect.objectContaining({ campo: "cupos" }),
      expect.objectContaining({ campo: "abordaje" })
    ]));
  });

  test("rechaza campos no permitidos en el cuerpo", async () => {
    const respuesta = await crearReserva(solicitudValida({ extra: "no permitido" })).expect(400);

    expect(respuesta.body.detalle.errores).toEqual(expect.arrayContaining([
      expect.objectContaining({ campo: "extra", motivo: "Campos no permitidos." })
    ]));
  });

  test("valida el identificador de la ruta de cancelación", async () => {
    const respuesta = await request(app)
      .post("/reservas/id%20invalido/cancelar")
      .set("x-gateway-secret", secret)
      .expect(400);

    expect(respuesta.body.codigo).toBe("solicitud_invalida");
    expect(respuesta.body.detalle.origen).toBe("params");
  });

  test("cancela una reserva existente y libera los cupos", async () => {
    const creada = await crearReserva(solicitudValida()).expect(201);

    const respuesta = await request(app)
      .post(`/reservas/${creada.body.reserva.id}/cancelar`)
      .set("x-gateway-secret", secret)
      .expect(200);

    expect(respuesta.body).toEqual({
      mensaje: "Reserva cancelada correctamente.",
      reservaId: creada.body.reserva.id,
      estado: "cancelada",
      penalizacion: 0,
      cuposLiberados: 2,
      cancelacionTardia: false
    });
  });

  test("devuelve 404 al cancelar una reserva inexistente", async () => {
    const respuesta = await request(app)
      .post("/reservas/reserva-inexistente/cancelar")
      .set("x-gateway-secret", secret)
      .expect(404);

    expect(respuesta.body).toEqual({
      codigo: "reserva_no_encontrada",
      mensaje: "No se encontró la reserva solicitada.",
      detalle: {}
    });
  });

  test("rechaza una reserva cuando no hay cupos disponibles", async () => {
    const solicitud = solicitudValida({ cupos: 5 });
    await crearReserva(solicitud).expect(201);
    const respuesta = await crearReserva({
      ...solicitud,
      pasajeroId: "otro-pasajero",
      cupos: 2
    }).expect(409);

    expect(respuesta.body.codigo).toBe("cupos_no_disponibles");
  });
});
