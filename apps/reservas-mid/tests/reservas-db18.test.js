const { GatewayError } = require("../dist/clients/gateway.client");
const { crearAdaptadorReservasCrud } = require("../dist/clients/reservas-crud.adapter");
const { ErrorNegocio } = require("../dist/errors/errores");
const { crearServiciosReservas } = require("../dist/services/reservas.service");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ahora = () => new Date("2026-12-01T12:00:00Z");

function reserva(overrides = {}) {
  return {
    id: "reserva-1",
    ruta_id: "ruta-1",
    pasajero_id: "pasajero-1",
    conductor_id: "conductor-1",
    cupos: 2,
    abordaje: "Campus",
    descenso: "Parque",
    costo: 10.03,
    estado: "confirmada",
    penalizacion: 0,
    idOperacion: "a5905f07-7868-48e9-8360-8a4ebe308649",
    ...overrides
  };
}

function ruta(minutos = 30) {
  return {
    id: "ruta-1",
    conductorId: "conductor-1",
    origen: { nombre: "A", punto: { type: "Point", coordinates: [-74.07, 4.6] } },
    destino: { nombre: "B", punto: { type: "Point", coordinates: [-74.07, 4.65] } },
    trazado: { type: "LineString", coordinates: [[-74.07, 4.6], [-74.07, 4.65]] },
    salida: new Date(ahora().getTime() + minutos * 60_000).toISOString(),
    cuposTotales: 6,
    cuposDisponibles: 2,
    precioTotal: 12_000,
    estado: "abierta"
  };
}

function crearEscenario(overrides = {}) {
  const estado = { reserva: overrides.reserva ?? reserva() };
  const rutas = {
    obtenerRuta: jest.fn(async () => overrides.ruta ?? ruta()),
    actualizarCupos: jest.fn(async () => ({ cuposDisponibles: 4, estado: "abierta" })),
    ...overrides.rutas
  };
  const reservasCrud = {
    listarActivas: jest.fn(),
    crearReserva: jest.fn(),
    buscarPorId: jest.fn(async () => estado.reserva),
    consultarOperacion: jest.fn(async (id) => (estado.operacion === id ? estado.reserva : undefined)),
    cancelarReserva: jest.fn(async (id, penalizacion, operacion) => {
      estado.reserva = { ...estado.reserva, id, estado: "cancelada", penalizacion };
      estado.operacion = operacion;
      return estado.reserva;
    }),
    ...overrides.reservasCrud
  };
  const servicios = crearServiciosReservas({
    rutas,
    reputacion: { obtenerPuntaje: jest.fn() },
    reservasCrud,
    ahora
  });
  return { estado, rutas, reservasCrud, servicios };
}

describe("DB18 - cancelación: reglas y errores", () => {
  test("aplica HALF_UP en COP y persiste antes de devolver cupos", async () => {
    const eventos = [];
    const { rutas, reservasCrud, servicios } = crearEscenario({
      ruta: ruta(30),
      reserva: reserva({ costo: 10.03, cupos: 2 }),
      reservasCrud: {
        cancelarReserva: jest.fn(async (id, penalizacion, operacion) => {
          eventos.push(["cancelar", operacion, penalizacion]);
          return { ...reserva({ costo: 10.03, cupos: 2 }), id, estado: "cancelada", penalizacion };
        })
      },
      rutas: {
        actualizarCupos: jest.fn(async () => {
          eventos.push(["cupo"]);
          return { cuposDisponibles: 4, estado: "abierta" };
        })
      }
    });

    const resultado = await servicios.cancelarReserva("reserva-1");

    expect(resultado).toMatchObject({
      estado: "cancelada",
      penalizacion: 5.02,
      cuposLiberados: 2,
      cancelacionTardia: true
    });
    expect(reservasCrud.cancelarReserva).toHaveBeenCalledWith(
      "reserva-1",
      5.02,
      expect.stringMatching(UUID)
    );
    expect(eventos[0][0]).toBe("cancelar");
    expect(eventos.filter((e) => e[0] === "cupo")).toHaveLength(2);
  });

  test("repetición idéntica tras cancelación persistida no genera efectos duplicados", async () => {
    const { rutas, reservasCrud, servicios } = crearEscenario({ ruta: ruta(90) });

    const primera = await servicios.cancelarReserva("reserva-1");
    rutas.actualizarCupos.mockClear();
    reservasCrud.cancelarReserva.mockClear();

    await expect(servicios.cancelarReserva("reserva-1")).rejects.toMatchObject({
      status: 409,
      codigo: "estado_reserva_invalido"
    });
    expect(primera.cuposLiberados).toBe(2);
    expect(reservasCrud.cancelarReserva).not.toHaveBeenCalled();
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();
  });

  test("distingue 404, 409 y 503 de conciliación con UUID original", async () => {
    const ausente = crearEscenario({
      reservasCrud: { buscarPorId: jest.fn(async () => undefined) }
    });
    await expect(ausente.servicios.cancelarReserva("reserva-x")).rejects.toMatchObject({
      status: 404,
      codigo: "reserva_no_encontrada"
    });

    const completada = crearEscenario({ reserva: reserva({ estado: "completada" }) });
    await expect(completada.servicios.cancelarReserva("reserva-1")).rejects.toMatchObject({
      status: 409,
      codigo: "estado_reserva_invalido"
    });
    expect(completada.rutas.actualizarCupos).not.toHaveBeenCalled();

    let idOperacion;
    const conciliacion = crearEscenario({
      reservasCrud: {
        cancelarReserva: jest.fn(async (_id, _pen, op) => {
          idOperacion = op;
          throw new ErrorNegocio(
            503,
            "operacion_pendiente_conciliacion",
            "Resultado pendiente.",
            { idOperacion: op }
          );
        })
      }
    });
    await expect(conciliacion.servicios.cancelarReserva("reserva-1")).rejects.toMatchObject({
      status: 503,
      codigo: "operacion_pendiente_conciliacion",
      detalle: { idOperacion: expect.stringMatching(UUID) }
    });
    expect(conciliacion.rutas.actualizarCupos).not.toHaveBeenCalled();
    expect(idOperacion).toMatch(UUID);
  });

  test("devuelve una sola vez cada cupo ante fallo parcial definitivo", async () => {
    let rechazos = 1;
    const { rutas, reservasCrud, servicios } = crearEscenario({
      reserva: reserva({ cupos: 3 }),
      rutas: {
        actualizarCupos: jest.fn(async () => {
          if (rutas.actualizarCupos.mock.calls.length === 2 && rechazos > 0) {
            rechazos -= 1;
            throw new GatewayError(409, "request", {
              codigo: "ruta_cerrada",
              mensaje: "La ruta no acepta la devolución."
            });
          }
          return { cuposDisponibles: 4, estado: "abierta" };
        })
      }
    });

    await expect(servicios.cancelarReserva("reserva-1")).rejects.toMatchObject({
      status: 503,
      codigo: "compensacion_fallida",
      detalle: { cuposDevueltos: 1, cuposNoDevueltos: 2 }
    });

    const resultado = await servicios.cancelarReserva("reserva-1");
    expect(resultado.cuposLiberados).toBe(3);
    expect(reservasCrud.cancelarReserva).toHaveBeenCalledTimes(1);
    expect(rutas.actualizarCupos).toHaveBeenCalledTimes(4);
  });
});

describe("DB18 - idempotencia CRUD de cancelación", () => {
  function crearCliente() {
    const operaciones = new Map();
    let escrituras = 0;
    let actual = reserva({ estado: "confirmada", cupos: 1 });
    const cliente = {
      consultarActivas: jest.fn(),
      confirmarReserva: jest.fn(),
      obtenerReserva: jest.fn(async () => actual),
      consultarOperacion: jest.fn(async (id) => {
        const operacion = operaciones.get(id);
        if (!operacion) {
          throw new GatewayError(404, "request", {
            codigo: "operacion_no_encontrada",
            mensaje: "La operación no existe."
          });
        }
        return { ...actual, penalizacion: operacion.penalizacion };
      }),
      cancelarReserva: jest.fn(async (id, entrada) => {
        const previa = operaciones.get(entrada.idOperacion);
        if (previa) {
          if (previa.id !== id || previa.penalizacion !== entrada.penalizacion) {
            throw new GatewayError(409, "request", {
              codigo: "conflicto_idempotencia",
              mensaje: "La operación ya existe con datos distintos."
            });
          }
          return { ...actual, estado: "cancelada", penalizacion: previa.penalizacion };
        }
        if (actual.estado === "cancelada") {
          throw new GatewayError(409, "request", {
            codigo: "reserva_ya_cancelada",
            mensaje: "La reserva ya está cancelada."
          });
        }
        escrituras += 1;
        actual = { ...actual, estado: "cancelada", penalizacion: entrada.penalizacion };
        operaciones.set(entrada.idOperacion, { id, penalizacion: entrada.penalizacion });
        return actual;
      })
    };
    return { cliente, totalEscrituras: () => escrituras };
  }

  test("replay 200 sin efectos, 409 por datos distintos y 409 por UUID nuevo", async () => {
    const { cliente, totalEscrituras } = crearCliente();
    const adaptador = crearAdaptadorReservasCrud(cliente);
    const idOperacion = "7b0f3d2a-9d47-4c85-83ad-f18f0e68e3e7";

    await expect(adaptador.cancelarReserva("reserva-1", 5.02, idOperacion))
      .resolves.toMatchObject({ estado: "cancelada", penalizacion: 5.02 });
    await expect(adaptador.cancelarReserva("reserva-1", 5.02, idOperacion))
      .resolves.toMatchObject({ estado: "cancelada", penalizacion: 5.02 });
    expect(totalEscrituras()).toBe(1);

    await expect(adaptador.cancelarReserva("reserva-1", 5.03, idOperacion))
      .rejects.toMatchObject({ status: 409, codigo: "conflicto_idempotencia" });
    expect(totalEscrituras()).toBe(1);

    await expect(adaptador.cancelarReserva(
      "reserva-1",
      5.02,
      "0e48f10d-3a4e-4f37-ae8a-4f5c5a3a0d08"
    )).rejects.toMatchObject({ status: 409, codigo: "reserva_ya_cancelada" });
    expect(totalEscrituras()).toBe(1);
  });
});
