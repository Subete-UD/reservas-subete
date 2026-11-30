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

function puntaje(overrides = {}) {
  return {
    puntaje: 4.5,
    insignia: "confiable",
    viajesCompletados: 10,
    tasaCancelacion: 0.1,
    totalCalificaciones: 10,
    ...overrides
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

describe("DB04 - validación de reputación", () => {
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

  test("responde 403 usuario_bloqueado si la insignia es en_observacion", async () => {
    const { app, rutas, reputacion, reservasCrud } = crearEscenario({
      reputacion: {
        obtenerPuntaje: jest.fn(async () => puntaje({ insignia: "en_observacion" }))
      }
    });

    const respuesta = await reservar(app).expect(403);

    expect(respuesta.body).toEqual({
      codigo: "usuario_bloqueado",
      mensaje: "El pasajero no puede reservar cupos.",
      detalle: {}
    });
    expect(rutas.obtenerRuta).toHaveBeenCalledWith("ruta-1");
    expect(reputacion.obtenerPuntaje).toHaveBeenCalledWith("pasajero-1");
    expect(rutas.obtenerRuta.mock.invocationCallOrder[0]).toBeLessThan(
      reputacion.obtenerPuntaje.mock.invocationCallOrder[0]
    );
    expect(reservasCrud.listarActivas).not.toHaveBeenCalled();
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();
    expect(reservasCrud.crearReserva).not.toHaveBeenCalled();
  });

  test.each(["nuevo", "confiable", "regular"])(
    "continúa la reserva con la insignia %s",
    async (insignia) => {
      const { app, reputacion, reservasCrud } = crearEscenario({
        reputacion: {
          obtenerPuntaje: jest.fn(async () => puntaje({ insignia }))
        }
      });

      const respuesta = await reservar(app).expect(201);

      expect(respuesta.body.reserva).toMatchObject({
        id: "reserva-1",
        estado: "confirmada",
        pasajero_id: "pasajero-1"
      });
      expect(reputacion.obtenerPuntaje).toHaveBeenCalledWith("pasajero-1");
      expect(reservasCrud.crearReserva).toHaveBeenCalledWith(expect.objectContaining({
        pasajero_id: "pasajero-1"
      }));
    }
  );

  test("propaga el 404 de Reputación sin convertirlo en una regla de negocio", async () => {
    const { app, reputacion, reservasCrud, rutas } = crearEscenario({
      reputacion: {
        obtenerPuntaje: jest.fn(async () => {
          throw new GatewayError(404, "request");
        })
      }
    });

    const respuesta = await reservar(app).expect(404);

    expect(respuesta.body).toEqual({
      codigo: "recurso_no_encontrado",
      mensaje: "No se encontró el recurso solicitado en una dependencia.",
      detalle: {}
    });
    expect(rutas.obtenerRuta).toHaveBeenCalledWith("ruta-1");
    expect(reputacion.obtenerPuntaje).toHaveBeenCalledWith("pasajero-1");
    expect(reservasCrud.listarActivas).not.toHaveBeenCalled();
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();
    expect(reservasCrud.crearReserva).not.toHaveBeenCalled();
  });

  test("propaga una respuesta incompatible de Reputación como 502", async () => {
    const { app, reputacion, reservasCrud, rutas } = crearEscenario({
      reputacion: {
        obtenerPuntaje: jest.fn(async () => {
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
    expect(reputacion.obtenerPuntaje).toHaveBeenCalledWith("pasajero-1");
    expect(reservasCrud.listarActivas).not.toHaveBeenCalled();
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();
    expect(reservasCrud.crearReserva).not.toHaveBeenCalled();
  });

  test("propaga la indisponibilidad de Reputación como 503", async () => {
    const { app, reputacion, reservasCrud, rutas } = crearEscenario({
      reputacion: {
        obtenerPuntaje: jest.fn(async () => {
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
    expect(reputacion.obtenerPuntaje).toHaveBeenCalledWith("pasajero-1");
    expect(reservasCrud.listarActivas).not.toHaveBeenCalled();
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();
    expect(reservasCrud.crearReserva).not.toHaveBeenCalled();
  });
});
