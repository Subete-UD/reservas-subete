const request = require("supertest");
const { createApp } = require("../dist/app");
const { GatewayError } = require("../dist/clients/gateway.client");
const { crearServiciosReservas } = require("../dist/services/reservas.service");

const secreto = "secreto-ficticio-de-pruebas";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function solicitud(overrides = {}) {
  return {
    rutaId: "ruta-1",
    pasajeroId: "pasajero-1",
    cupos: 1,
    abordaje: "Campus",
    descenso: "Parque",
    ...overrides
  };
}

function ruta() {
  return {
    id: "ruta-1",
    conductorId: "conductor-1",
    origen: { nombre: "A", punto: { type: "Point", coordinates: [-74.07, 4.6] } },
    destino: { nombre: "B", punto: { type: "Point", coordinates: [-74.07, 4.65] } },
    trazado: { type: "LineString", coordinates: [[-74.07, 4.6], [-74.07, 4.65]] },
    salida: new Date(Date.now() + 86_400_000).toISOString(),
    cuposTotales: 6,
    cuposDisponibles: 6,
    precioTotal: 12_000,
    estado: "abierta"
  };
}

function puntaje() {
  return {
    puntaje: 4.5,
    insignia: "confiable",
    viajesCompletados: 10,
    tasaCancelacion: 0.1,
    totalCalificaciones: 10
  };
}

function crearEscenario(overrides = {}) {
  const rutas = {
    obtenerRuta: jest.fn(async () => ruta()),
    actualizarCupos: jest.fn(async () => ({ cuposDisponibles: 5, estado: "abierta" })),
    ...overrides.rutas
  };
  const reputacion = {
    obtenerPuntaje: jest.fn(async () => puntaje()),
    ...overrides.reputacion
  };
  const reservasCrud = {
    listarActivas: jest.fn(async () => []),
    crearReserva: jest.fn(async (datos) => ({
      ...datos,
      id: "reserva-1",
      estado: "confirmada",
      penalizacion: 0
    })),
    buscarPorId: jest.fn(),
    consultarOperacion: jest.fn(),
    cancelarReserva: jest.fn(),
    ...overrides.reservasCrud
  };
  const servicios = crearServiciosReservas({ rutas, reputacion, reservasCrud });
  return { app: createApp(undefined, servicios), rutas, reputacion, reservasCrud };
}

function reservar(app, datos = solicitud()) {
  return request(app)
    .post("/reservas/reservar-cupo")
    .set("x-gateway-secret", secreto)
    .send(datos);
}

describe("DB06 - descuento de cupos", () => {
  const secretoOriginal = process.env.GATEWAY_INTERNAL_SECRET;

  beforeAll(() => {
    process.env.GATEWAY_INTERNAL_SECRET = secreto;
  });

  afterAll(() => {
    if (secretoOriginal === undefined) {
      delete process.env.GATEWAY_INTERNAL_SECRET;
    } else {
      process.env.GATEWAY_INTERNAL_SECRET = secretoOriginal;
    }
  });

  test("preserva 409 sin_cupos del PATCH sin crear reserva", async () => {
    const errorSinCupos = new GatewayError(
      409,
      "request",
      {
        codigo: "sin_cupos",
        mensaje: "No hay cupos disponibles.",
        detalle: { disponibles: 0 }
      }
    );
    const { app, rutas, reservasCrud } = crearEscenario({
      rutas: {
        actualizarCupos: jest.fn(async () => {
          throw errorSinCupos;
        })
      }
    });

    const respuesta = await reservar(app).expect(409);

    expect(respuesta.body).toEqual({
      codigo: "sin_cupos",
      mensaje: "No hay cupos disponibles.",
      detalle: { disponibles: 0 }
    });
    expect(rutas.actualizarCupos).toHaveBeenCalledTimes(1);
    expect(rutas.actualizarCupos).toHaveBeenCalledWith("ruta-1", -1);
    expect(rutas.actualizarCupos).not.toHaveBeenCalledWith("ruta-1", 1);
    expect(reservasCrud.crearReserva).not.toHaveBeenCalled();
  });

  test.each([
    {
      nombre: "502 incompatible",
      error: new GatewayError(
        502,
        "request",
        {
          codigo: "respuesta_dependencia_incompatible",
          mensaje: "La dependencia devolvió una respuesta incompatible.",
          detalle: {}
        },
        "incompatible"
      )
    },
    {
      nombre: "fallo de transporte",
      error: new GatewayError(503, "request", undefined, "transport")
    },
    {
      nombre: "timeout",
      error: new GatewayError(503, "request", undefined, "timeout")
    }
  ])("no asume el descuento ante $nombre", async ({ error }) => {
    const { app, rutas, reservasCrud } = crearEscenario({
      rutas: {
        actualizarCupos: jest.fn(async () => {
          throw error;
        })
      }
    });

    const respuesta = await reservar(app).expect(503);

    expect(respuesta.body).toEqual({
      codigo: "operacion_pendiente_conciliacion",
      mensaje: "No fue posible confirmar el resultado de la operación.",
      detalle: { idOperacion: expect.stringMatching(uuid) }
    });
    expect(rutas.actualizarCupos).toHaveBeenCalledTimes(1);
    expect(rutas.actualizarCupos).toHaveBeenCalledWith("ruta-1", -1);
    expect(rutas.actualizarCupos).not.toHaveBeenCalledWith("ruta-1", 1);
    expect(reservasCrud.crearReserva).not.toHaveBeenCalled();
  });

  test("descuenta un cupo y conserva el UUID en la confirmación", async () => {
    const { app, rutas, reservasCrud } = crearEscenario();

    const respuesta = await reservar(app).expect(201);

    expect(respuesta.body.reserva).toMatchObject({
      id: "reserva-1",
      estado: "confirmada"
    });
    expect(rutas.actualizarCupos).toHaveBeenCalledTimes(1);
    expect(rutas.actualizarCupos).toHaveBeenCalledWith("ruta-1", -1);
    expect(rutas.actualizarCupos).not.toHaveBeenCalledWith("ruta-1", 1);
    expect(reservasCrud.crearReserva).toHaveBeenCalledWith(expect.objectContaining({
      idOperacion: expect.stringMatching(uuid)
    }));
  });

  test("devuelve el cupo ante un rechazo definitivo posterior al descuento", async () => {
    const { app, rutas, reservasCrud } = crearEscenario({
      reservasCrud: {
        crearReserva: jest.fn(async () => {
          throw new GatewayError(
            409,
            "request",
            {
              codigo: "conflicto_dependencia",
              mensaje: "La dependencia rechazó la operación.",
              detalle: {}
            }
          );
        })
      }
    });

    const respuesta = await reservar(app).expect(409);

    expect(respuesta.body).toEqual({
      codigo: "conflicto_dependencia",
      mensaje: "La dependencia rechazó la operación.",
      detalle: {}
    });
    expect(rutas.actualizarCupos.mock.calls).toEqual([
      ["ruta-1", -1],
      ["ruta-1", 1]
    ]);
    expect(reservasCrud.crearReserva).toHaveBeenCalledTimes(1);
  });
});
