const request = require("supertest");
const { createApp } = require("../dist/app");
const { GatewayError } = require("../dist/clients/gateway.client");
const { crearServiciosReservas } = require("../dist/services/reservas.service");

const secreto = "secreto-ficticio-de-pruebas";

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

function reservaActiva(estado) {
  return {
    id: "reserva-activa-1",
    ruta_id: "ruta-1",
    pasajero_id: "pasajero-1",
    conductor_id: "conductor-1",
    cupos: 1,
    abordaje: "Campus",
    descenso: "Parque",
    costo: 0,
    estado,
    penalizacion: 0,
    idOperacion: "9c1d3a2e-6f4b-4a1d-8a1c-2e7b5f0d9a44"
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

describe("DB05 - detección de reservas duplicadas", () => {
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

  test.each(["pendiente", "confirmada"])(
    "devuelve 409 reserva_duplicada para una activa %s",
    async (estado) => {
      const { app, reputacion, reservasCrud, rutas } = crearEscenario({
        reservasCrud: {
          listarActivas: jest.fn(async () => [reservaActiva(estado)])
        }
      });

      const respuesta = await reservar(app).expect(409);

      expect(respuesta.body).toEqual({
        codigo: "reserva_duplicada",
        mensaje: "El pasajero ya tiene una reserva activa en la ruta.",
        detalle: {}
      });
      expect(reputacion.obtenerPuntaje).toHaveBeenCalledWith("pasajero-1");
      expect(reservasCrud.listarActivas).toHaveBeenCalledWith({
        usuarioId: "pasajero-1",
        rutaId: "ruta-1"
      });
      expect(reputacion.obtenerPuntaje.mock.invocationCallOrder[0]).toBeLessThan(
        reservasCrud.listarActivas.mock.invocationCallOrder[0]
      );
      expect(rutas.actualizarCupos).not.toHaveBeenCalled();
      expect(reservasCrud.crearReserva).not.toHaveBeenCalled();
    }
  );

  test("consulta las activas antes de descontar cupos cuando no hay duplicado", async () => {
    const { app, rutas, reputacion, reservasCrud } = crearEscenario();

    const respuesta = await reservar(app).expect(201);

    expect(respuesta.body.reserva).toMatchObject({
      id: "reserva-1",
      estado: "confirmada"
    });
    expect(reputacion.obtenerPuntaje.mock.invocationCallOrder[0]).toBeLessThan(
      reservasCrud.listarActivas.mock.invocationCallOrder[0]
    );
    expect(reservasCrud.listarActivas.mock.invocationCallOrder[0]).toBeLessThan(
      rutas.actualizarCupos.mock.invocationCallOrder[0]
    );
    expect(rutas.actualizarCupos.mock.invocationCallOrder[0]).toBeLessThan(
      reservasCrud.crearReserva.mock.invocationCallOrder[0]
    );
    expect(reservasCrud.listarActivas).toHaveBeenCalledWith({
      usuarioId: "pasajero-1",
      rutaId: "ruta-1"
    });
  });

  test("propaga el 503 de la consulta de activas sin descontar cupos", async () => {
    const { app, rutas, reservasCrud } = crearEscenario({
      reservasCrud: {
        listarActivas: jest.fn(async () => {
          throw new GatewayError(503, "request", undefined, "transport");
        })
      }
    });

    const respuesta = await reservar(app).expect(503);

    expect(respuesta.body).toEqual({
      codigo: "servicio_no_disponible",
      mensaje: "Una dependencia no está disponible.",
      detalle: {}
    });
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();
    expect(reservasCrud.crearReserva).not.toHaveBeenCalled();
  });

  test("propaga el 502 incompatible de la consulta de activas", async () => {
    const { app, rutas, reservasCrud } = crearEscenario({
      reservasCrud: {
        listarActivas: jest.fn(async () => {
          throw new GatewayError(
            502,
            "request",
            {
              codigo: "respuesta_dependencia_incompatible",
              mensaje: "La dependencia devolvió una respuesta incompatible.",
              detalle: {}
            },
            "incompatible"
          );
        })
      }
    });

    const respuesta = await reservar(app).expect(502);

    expect(respuesta.body).toEqual({
      codigo: "respuesta_dependencia_incompatible",
      mensaje: "La dependencia devolvió una respuesta incompatible.",
      detalle: {}
    });
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();
    expect(reservasCrud.crearReserva).not.toHaveBeenCalled();
  });

  test("no trata una excepción de la consulta como lista vacía", async () => {
    const registro = jest.spyOn(console, "error").mockImplementation(() => {});
    const { app, rutas, reservasCrud } = crearEscenario({
      reservasCrud: {
        listarActivas: jest.fn(async () => {
          throw new Error("fallo inesperado");
        })
      }
    });

    try {
      const respuesta = await reservar(app).expect(500);

      expect(respuesta.body).toEqual({
        codigo: "error_interno",
        mensaje: "Ocurrió un error interno en el servicio.",
        detalle: {}
      });
      expect(rutas.actualizarCupos).not.toHaveBeenCalled();
      expect(reservasCrud.crearReserva).not.toHaveBeenCalled();
    } finally {
      registro.mockRestore();
    }
  });
});
