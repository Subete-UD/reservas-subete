const request = require("supertest");
const { createApp } = require("../dist/app");
const { GatewayError } = require("../dist/clients/gateway.client");
const { ErrorNegocio } = require("../dist/errors/errores");
const { crearServiciosReservas } = require("../dist/services/reservas.service");

const secreto = "secreto-ficticio-de-pruebas";
const ahora = () => new Date("2026-12-01T12:00:00Z");
const idOperacion = "a5905f07-7868-48e9-8360-8a4ebe308649";

function reserva(overrides = {}) {
  return {
    id: "reserva-1",
    ruta_id: "ruta-1",
    pasajero_id: "pasajero-1",
    conductor_id: "conductor-1",
    cupos: 1,
    abordaje: "Campus",
    descenso: "Parque",
    costo: 100,
    estado: "confirmada",
    penalizacion: 0,
    idOperacion,
    ...overrides
  };
}

function ruta(overrides = {}) {
  return {
    id: "ruta-1",
    conductorId: "conductor-1",
    origen: { nombre: "A", punto: { type: "Point", coordinates: [-74.07, 4.6] } },
    destino: { nombre: "B", punto: { type: "Point", coordinates: [-74.07, 4.65] } },
    trazado: { type: "LineString", coordinates: [[-74.07, 4.6], [-74.07, 4.65]] },
    salida: "2026-12-02T12:00:00Z",
    cuposTotales: 6,
    cuposDisponibles: 5,
    precioTotal: 12_000,
    estado: "abierta",
    ...overrides
  };
}

function crearEscenario(overrides = {}) {
  const rutas = {
    obtenerRuta: jest.fn(async () => ruta()),
    actualizarCupos: jest.fn(async () => ({ cuposDisponibles: 6, estado: "abierta" })),
    ...overrides.rutas
  };
  const reservasCrud = {
    listarActivas: jest.fn(),
    crearReserva: jest.fn(),
    buscarPorId: jest.fn(async () => reserva()),
    consultarOperacion: jest.fn(),
    cancelarReserva: jest.fn(async (id, penalizacion) => reserva({
      id,
      estado: "cancelada",
      penalizacion
    })),
    ...overrides.reservasCrud
  };
  const servicios = crearServiciosReservas({
    rutas,
    reputacion: { obtenerPuntaje: jest.fn() },
    reservasCrud,
    ahora
  });

  return {
    app: createApp(undefined, servicios),
    rutas,
    reservasCrud
  };
}

function cancelar(app) {
  return request(app)
    .post("/reservas/reserva-1/cancelar")
    .set("x-gateway-secret", secreto);
}

describe("DB12 - validaciones de cancelación", () => {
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

  test("responde 404 y no consulta la ruta cuando la reserva no existe", async () => {
    const { app, rutas, reservasCrud } = crearEscenario({
      reservasCrud: { buscarPorId: jest.fn(async () => undefined) }
    });

    const respuesta = await cancelar(app).expect(404);

    expect(respuesta.body).toEqual({
      codigo: "reserva_no_encontrada",
      mensaje: "No se encontró la reserva solicitada.",
      detalle: {}
    });
    expect(rutas.obtenerRuta).not.toHaveBeenCalled();
    expect(reservasCrud.cancelarReserva).not.toHaveBeenCalled();
  });

  test.each(["cancelada", "completada"])(
    "responde 409 sin consultar la ruta cuando la reserva está %s",
    async (estado) => {
      const { app, rutas, reservasCrud } = crearEscenario({
        reservasCrud: { buscarPorId: jest.fn(async () => reserva({ estado })) }
      });

      const respuesta = await cancelar(app).expect(409);

      expect(respuesta.body).toEqual({
        codigo: "estado_reserva_invalido",
        mensaje: "La reserva no puede cancelarse.",
        detalle: {}
      });
      expect(rutas.obtenerRuta).not.toHaveBeenCalled();
      expect(reservasCrud.cancelarReserva).not.toHaveBeenCalled();
    }
  );

  test("propaga 503 cuando falla la consulta de la reserva", async () => {
    const { app, rutas } = crearEscenario({
      reservasCrud: {
        buscarPorId: jest.fn(async () => {
          throw new GatewayError(503, "request", undefined, "transport");
        })
      }
    });

    const respuesta = await cancelar(app).expect(503);

    expect(respuesta.body).toEqual({
      codigo: "servicio_no_disponible",
      mensaje: "Una dependencia no está disponible.",
      detalle: {}
    });
    expect(rutas.obtenerRuta).not.toHaveBeenCalled();
  });

  test("no confunde un 404 de la ruta con una reserva ausente", async () => {
    const { app, reservasCrud } = crearEscenario({
      rutas: {
        obtenerRuta: jest.fn(async () => {
          throw new GatewayError(404, "request", {
            codigo: "ruta_no_encontrada",
            mensaje: "No se encontró la ruta."
          });
        })
      }
    });

    const respuesta = await cancelar(app).expect(503);

    expect(respuesta.body).toEqual({
      codigo: "servicio_no_disponible",
      mensaje: "No fue posible consultar la ruta de la reserva.",
      detalle: {}
    });
    expect(reservasCrud.cancelarReserva).not.toHaveBeenCalled();
  });

  test("traduce el 404 de la escritura de cancelación a reserva ausente", async () => {
    const { app, rutas, reservasCrud } = crearEscenario({
      reservasCrud: {
        cancelarReserva: jest.fn(async () => {
          throw new GatewayError(404, "request", {
            codigo: "reserva_no_encontrada",
            mensaje: "No existe."
          });
        })
      }
    });

    const respuesta = await cancelar(app).expect(404);

    expect(respuesta.body).toEqual({
      codigo: "reserva_no_encontrada",
      mensaje: "No se encontró la reserva solicitada.",
      detalle: {}
    });
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();
  });

  test("conserva el 503 de conciliación y no libera cupos sin confirmación", async () => {
    const { app, rutas } = crearEscenario({
      reservasCrud: {
        cancelarReserva: jest.fn(async () => {
          throw new ErrorNegocio(
            503,
            "operacion_pendiente_conciliacion",
            "Resultado pendiente.",
            { idOperacion }
          );
        })
      }
    });

    const respuesta = await cancelar(app).expect(503);

    expect(respuesta.body).toEqual({
      codigo: "operacion_pendiente_conciliacion",
      mensaje: "Resultado pendiente.",
      detalle: { idOperacion }
    });
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();
  });
});
