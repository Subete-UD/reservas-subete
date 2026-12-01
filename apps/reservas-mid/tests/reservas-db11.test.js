const request = require("supertest");
const { createApp } = require("../dist/app");
const { crearServiciosReservas } = require("../dist/services/reservas.service");

const secreto = "secreto-ficticio-de-pruebas";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function solicitud(overrides = {}) {
  return {
    rutaId: "ruta-1",
    pasajeroId: "pasajero-1",
    cupos: 2,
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

function crearEscenario() {
  const orden = [];
  const rutas = {
    obtenerRuta: jest.fn(async (rutaId) => {
      orden.push(`obtenerRuta:${rutaId}`);
      return ruta();
    }),
    actualizarCupos: jest.fn(async (rutaId, delta) => {
      orden.push(`actualizarCupos:${rutaId}:${delta}`);
      return { cuposDisponibles: 6 - Math.abs(delta), estado: "abierta" };
    })
  };
  const reputacion = {
    obtenerPuntaje: jest.fn(async (perfilId) => {
      orden.push(`obtenerPuntaje:${perfilId}`);
      return puntaje();
    })
  };
  const reservasCrud = {
    listarActivas: jest.fn(async (filtros) => {
      orden.push(`listarActivas:${filtros.usuarioId}:${filtros.rutaId}`);
      return [];
    }),
    crearReserva: jest.fn(async (datos) => {
      orden.push("crearReserva");
      return {
        ...datos,
        id: "reserva-1",
        estado: "confirmada",
        penalizacion: 0,
        creado_en: "2026-11-30T12:00:00-05:00",
        actualizado_en: "2026-11-30T12:00:00-05:00"
      };
    }),
    buscarPorId: jest.fn(),
    consultarOperacion: jest.fn(),
    cancelarReserva: jest.fn()
  };

  return {
    app: createApp(undefined, crearServiciosReservas({ rutas, reputacion, reservasCrud })),
    orden,
    rutas,
    reputacion,
    reservasCrud
  };
}

describe("DB11 - flujo completo de reserva de cupos", () => {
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

  test("integra el orden oficial y responde 201 con el contrato público", async () => {
    const { app, orden, rutas, reputacion, reservasCrud } = crearEscenario();

    const respuesta = await request(app)
      .post("/reservas/reservar-cupo")
      .set("x-gateway-secret", secreto)
      .send(solicitud())
      .expect(201);

    expect(orden).toEqual([
      "obtenerRuta:ruta-1",
      "obtenerPuntaje:pasajero-1",
      "listarActivas:pasajero-1:ruta-1",
      "actualizarCupos:ruta-1:-1",
      "actualizarCupos:ruta-1:-1",
      "crearReserva"
    ]);
    expect(respuesta.body).toEqual({
      mensaje: "Reserva confirmada correctamente.",
      reserva: {
        id: "reserva-1",
        ruta_id: "ruta-1",
        pasajero_id: "pasajero-1",
        conductor_id: "conductor-1",
        cupos: 2,
        abordaje: "Campus",
        descenso: "Parque",
        costo: 4000,
        estado: "confirmada",
        penalizacion: 0,
        creado_en: "2026-11-30T12:00:00-05:00",
        actualizado_en: "2026-11-30T12:00:00-05:00"
      },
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
    expect(Object.keys(respuesta.body.reserva).sort()).toEqual([
      "abordaje",
      "actualizado_en",
      "conductor_id",
      "costo",
      "creado_en",
      "cupos",
      "descenso",
      "estado",
      "id",
      "pasajero_id",
      "penalizacion",
      "ruta_id"
    ]);
    expect(rutas.obtenerRuta).toHaveBeenCalledWith("ruta-1");
    expect(reputacion.obtenerPuntaje).toHaveBeenCalledWith("pasajero-1");
    expect(reservasCrud.listarActivas).toHaveBeenCalledWith({
      usuarioId: "pasajero-1",
      rutaId: "ruta-1"
    });
    expect(rutas.actualizarCupos.mock.calls).toEqual([
      ["ruta-1", -1],
      ["ruta-1", -1]
    ]);
    expect(reservasCrud.crearReserva).toHaveBeenCalledWith({
      ruta_id: "ruta-1",
      pasajero_id: "pasajero-1",
      conductor_id: "conductor-1",
      cupos: 2,
      abordaje: "Campus",
      descenso: "Parque",
      costo: 4000,
      idOperacion: expect.stringMatching(uuid)
    });
  });
});
