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

function ruta(overrides = {}) {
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
    estado: "abierta",
    ...overrides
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
  const rutaBase = ruta(overrides.ruta);
  const rutas = {
    obtenerRuta: jest.fn(async () => rutaBase),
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

describe("DB03 - validación de ruta y disponibilidad", () => {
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

  test("convierte el 404 de Rutas en ruta_no_encontrada sin ejecutar reglas posteriores", async () => {
    const { app, rutas, reputacion, reservasCrud } = crearEscenario({
      rutas: {
        obtenerRuta: jest.fn(async () => {
          throw new GatewayError(404, "request", {
            codigo: "recurso_no_encontrado",
            mensaje: "No existe."
          });
        })
      }
    });

    const respuesta = await reservar(app, solicitud({ rutaId: "ruta-inexistente" })).expect(404);

    expect(respuesta.body).toEqual({
      codigo: "ruta_no_encontrada",
      mensaje: "No se encontró la ruta solicitada.",
      detalle: { rutaId: "ruta-inexistente" }
    });
    expect(rutas.obtenerRuta).toHaveBeenCalledWith("ruta-inexistente");
    expect(reputacion.obtenerPuntaje).not.toHaveBeenCalled();
    expect(reservasCrud.listarActivas).not.toHaveBeenCalled();
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();
    expect(reservasCrud.crearReserva).not.toHaveBeenCalled();
  });

  test.each(["llena", "cerrada"])("rechaza la ruta %s con 409 ruta_cerrada", async (estado) => {
    const { app, rutas, reputacion, reservasCrud } = crearEscenario({ ruta: { estado } });

    const respuesta = await reservar(app).expect(409);

    expect(respuesta.body).toEqual({
      codigo: "ruta_cerrada",
      mensaje: "La ruta no está abierta para reservas.",
      detalle: {}
    });
    expect(reputacion.obtenerPuntaje).not.toHaveBeenCalled();
    expect(reservasCrud.listarActivas).not.toHaveBeenCalled();
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();
    expect(reservasCrud.crearReserva).not.toHaveBeenCalled();
  });

  test("propaga una respuesta incompatible de Rutas como 502", async () => {
    const { app, rutas, reputacion, reservasCrud } = crearEscenario({
      rutas: {
        obtenerRuta: jest.fn(async () => {
          throw new GatewayError(502, "request", {
            codigo: "respuesta_dependencia_incompatible",
            mensaje: "La dependencia devolvió una respuesta incompatible.",
            detalle: {}
          }, "incompatible");
        })
      }
    });

    const respuesta = await reservar(app).expect(502);

    expect(respuesta.body).toEqual({
      codigo: "respuesta_dependencia_incompatible",
      mensaje: "La dependencia devolvió una respuesta incompatible.",
      detalle: {}
    });
    expect(reputacion.obtenerPuntaje).not.toHaveBeenCalled();
    expect(reservasCrud.crearReserva).not.toHaveBeenCalled();
  });

  test("propaga la indisponibilidad de Rutas como 503 sin convertirla en ruta cerrada", async () => {
    const { app, rutas, reputacion, reservasCrud } = crearEscenario({
      rutas: {
        obtenerRuta: jest.fn(async () => {
          throw new GatewayError(503, "request", {
            codigo: "servicio_no_disponible",
            mensaje: "Una dependencia no está disponible."
          }, "transport");
        })
      }
    });

    const respuesta = await reservar(app).expect(503);

    expect(respuesta.body.codigo).toBe("servicio_no_disponible");
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();
    expect(reputacion.obtenerPuntaje).not.toHaveBeenCalled();
    expect(reservasCrud.crearReserva).not.toHaveBeenCalled();
  });

  test("acepta una ruta abierta y persiste el conductor efectivo", async () => {
    const { app, rutas, reservasCrud } = crearEscenario();

    const respuesta = await reservar(app).expect(201);

    expect(respuesta.body.reserva).toMatchObject({
      id: "reserva-1",
      estado: "confirmada"
    });
    expect(rutas.obtenerRuta).toHaveBeenCalledWith("ruta-1");
    expect(reservasCrud.crearReserva).toHaveBeenCalledWith(expect.objectContaining({
      ruta_id: "ruta-1",
      conductor_id: "conductor-1"
    }));
  });
});
