const request = require("supertest");
const { createApp } = require("../dist/app");
const { GatewayError } = require("../dist/clients/gateway.client");
const { ErrorNegocio } = require("../dist/errors/errores");
const { crearServiciosReservas } = require("../dist/services/reservas.service");

const secreto = "secreto-ficticio-de-pruebas";

function ruta(overrides = {}) {
  return {
    id: "ruta-1",
    conductorId: "conductor-1",
    origen: { nombre: "A", punto: { type: "Point", coordinates: [-74.07, 4.6] } },
    destino: { nombre: "B", punto: { type: "Point", coordinates: [-74.07, 4.65] } },
    trazado: { type: "LineString", coordinates: [[-74.07, 4.6], [-74.07, 4.65]] },
    salida: "2026-12-02T12:00:00Z",
    cuposTotales: 1,
    cuposDisponibles: 1,
    precioTotal: 10_000,
    estado: "abierta",
    ...overrides
  };
}

function puntaje() {
  return { puntaje: 4.8, insignia: "confiable", viajesCompletados: 20, tasaCancelacion: 0, totalCalificaciones: 20 };
}

function crearEscenario(overrides = {}) {
  let cupos = 1;
  const activas = [];
  const reservas = [];
  const rutas = {
    obtenerRuta: jest.fn(async () => ruta()),
    actualizarCupos: jest.fn(async (_id, delta) => {
      if (delta < 0) {
        if (cupos <= 0) {
          throw new GatewayError(409, "request", { codigo: "sin_cupos", mensaje: "No hay cupos." });
        }
        cupos += delta;
        return { cuposDisponibles: cupos, estado: cupos === 0 ? "llena" : "abierta" };
      }
      cupos += delta;
      return { cuposDisponibles: cupos, estado: "abierta" };
    }),
    ...overrides.rutas
  };
  const reservasCrud = {
    listarActivas: jest.fn(async ({ usuarioId, rutaId }) => activas.filter((r) => r.pasajero_id === usuarioId && r.ruta_id === rutaId)),
    crearReserva: jest.fn(async (datos) => {
      const existente = activas.find((r) => r.pasajero_id === datos.pasajero_id && r.ruta_id === datos.ruta_id);
      if (existente) {
        throw new GatewayError(409, "request", { codigo: "reserva_duplicada", mensaje: "Reserva activa duplicada." });
      }
      const reserva = { id: `res-${reservas.length + 1}`, ...datos, estado: "confirmada", penalizacion: 0 };
      reservas.push(reserva);
      activas.push(reserva);
      return reserva;
    }),
    buscarPorId: jest.fn(),
    consultarOperacion: jest.fn(),
    cancelarReserva: jest.fn(),
    ...overrides.reservasCrud
  };
  const servicios = crearServiciosReservas({
    rutas,
    reputacion: { obtenerPuntaje: jest.fn(async () => puntaje()) },
    reservasCrud,
    ...(overrides.servicios ?? {})
  });
  return { app: createApp(undefined, servicios), servicios, rutas, reservasCrud, reservas, activas, estado: () => ({ cupos }) };
}

function reservar(app, pasajeroId) {
  return request(app)
    .post("/reservas/reservar-cupo")
    .set("x-gateway-secret", secreto)
    .send({ rutaId: "ruta-1", pasajeroId, cupos: 1, abordaje: "A", descenso: "B" });
}

describe("DB19 - concurrencia de reserva", () => {
  const original = process.env.GATEWAY_INTERNAL_SECRET;
  beforeAll(() => { process.env.GATEWAY_INTERNAL_SECRET = secreto; });
  afterAll(() => {
    if (original === undefined) delete process.env.GATEWAY_INTERNAL_SECRET;
    else process.env.GATEWAY_INTERNAL_SECRET = original;
  });

  test("dos pasajeros compiten por el último cupo: una 201 y una 409", async () => {
    const { app, reservasCrud, estado } = crearEscenario();
    const [a, b] = await Promise.all([reservar(app, "pasajero-1"), reservar(app, "pasajero-2")]);
    const statuses = [a.status, b.status].sort((x, y) => x - y);

    expect(statuses).toEqual([201, 409]);
    expect(reservasCrud.crearReserva).toHaveBeenCalledTimes(1);
    expect(estado().cupos).toBe(0);
  });

  test("misma pareja pasajero/ruta concurrente no crea más de una activa", async () => {
    const { app, reservasCrud, rutas, activas } = crearEscenario({
      rutas: {
        actualizarCupos: jest.fn(async () => ({ cuposDisponibles: 0, estado: "llena" }))
      }
    });
    const [a, b] = await Promise.all([reservar(app, "pasajero-1"), reservar(app, "pasajero-1")]);
    const statuses = [a.status, b.status].sort((x, y) => x - y);

    expect(statuses).toEqual([201, 409]);
    expect(reservasCrud.crearReserva).toHaveBeenCalledTimes(1);
    expect(rutas.actualizarCupos.mock.calls.filter((c) => c[1] === -1)).toHaveLength(1);
    expect(activas.filter((r) => r.pasajero_id === "pasajero-1" && r.ruta_id === "ruta-1")).toHaveLength(1);
  });

  test("un resultado ambiguo concurrente conserva un solo efecto de escritura", async () => {
    let llamadas = 0;
    const reserva = { id: "res-1", ruta_id: "ruta-1", pasajero_id: "pasajero-1", conductor_id: "conductor-1", cupos: 1, abordaje: "A", descenso: "B", costo: 10000, estado: "confirmada", penalizacion: 0 };
    const { servicios, rutas, reservasCrud } = crearEscenario({
      reservasCrud: {
        crearReserva: jest.fn(async () => {
          llamadas += 1;
          if (llamadas === 1) {
            throw new ErrorNegocio(503, "operacion_pendiente_conciliacion", "Pendiente.", { idOperacion: "11111111-1111-4111-8111-111111111111" });
          }
          return reserva;
        }),
        consultarOperacion: jest.fn(async () => reserva)
      }
    });
    const solicitud = { rutaId: "ruta-1", pasajeroId: "pasajero-1", cupos: 1, abordaje: "A", descenso: "B" };
    const resultados = await Promise.allSettled([servicios.reservarCupo(solicitud), servicios.reservarCupo(solicitud)]);

    expect(resultados.some((r) => r.status === "rejected")).toBe(true);
    expect(rutas.actualizarCupos.mock.calls.filter((c) => c[1] === 1)).toHaveLength(0);
    expect(reservasCrud.crearReserva.mock.calls.length).toBeGreaterThanOrEqual(1);
  });
});
