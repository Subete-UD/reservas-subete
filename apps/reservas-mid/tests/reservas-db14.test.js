const request = require("supertest");
const { createApp } = require("../dist/app");
const { GatewayError } = require("../dist/clients/gateway.client");
const { crearAdaptadorReservasCrud } = require("../dist/clients/reservas-crud.adapter");
const { ErrorNegocio } = require("../dist/errors/errores");
const { crearServiciosReservas } = require("../dist/services/reservas.service");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const idOperacionCreacion = "a5905f07-7868-48e9-8360-8a4ebe308649";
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
    costo: 100,
    estado: "confirmada",
    penalizacion: 0,
    idOperacion: idOperacionCreacion,
    ...overrides
  };
}

function ruta(minutos = 45) {
  return {
    id: "ruta-1",
    conductorId: "conductor-1",
    origen: { nombre: "A", punto: { type: "Point", coordinates: [-74.07, 4.6] } },
    destino: { nombre: "B", punto: { type: "Point", coordinates: [-74.07, 4.65] } },
    trazado: { type: "LineString", coordinates: [[-74.07, 4.6], [-74.07, 4.65]] },
    salida: new Date(ahora().getTime() + minutos * 60_000).toISOString(),
    cuposTotales: 6,
    cuposDisponibles: 1,
    precioTotal: 12_000,
    estado: "abierta"
  };
}

function crearEscenario(overrides = {}) {
  const estado = { reserva: overrides.reserva ?? reserva() };
  const rutas = {
    obtenerRuta: jest.fn(async () => overrides.ruta ?? ruta()),
    actualizarCupos: jest.fn(async () => ({ cuposDisponibles: 2, estado: "abierta" })),
    ...overrides.rutas
  };
  const reservasCrud = {
    listarActivas: jest.fn(),
    crearReserva: jest.fn(),
    buscarPorId: jest.fn(async () => estado.reserva),
    consultarOperacion: jest.fn(async (id) => {
      if (estado.operacion !== id) return undefined;
      return estado.reserva;
    }),
    cancelarReserva: jest.fn(async (id, penalizacion) => {
      estado.reserva = {
        ...estado.reserva,
        id,
        estado: "cancelada",
        penalizacion
      };
      estado.operacion = reservasCrud.cancelarReserva.mock.calls.at(-1)[2];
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

function cuentasDeCupos(resultado, idOperacion) {
  expect(resultado).toMatchObject({
    reservaId: "reserva-1",
    estado: "cancelada",
    penalizacion: 0,
    cuposLiberados: 2,
    cancelacionTardia: false
  });
  expect(idOperacion).toMatch(UUID);
}

describe("DB14 - cancelación y devolución de cupos", () => {
  test("el endpoint de DB15 devuelve el resultado completo y rechaza una nueva cancelación sin liberar más cupos", async () => {
    const { rutas, reservasCrud, servicios } = crearEscenario();
    const secretoAnterior = process.env.GATEWAY_INTERNAL_SECRET;
    process.env.GATEWAY_INTERNAL_SECRET = "secreto-prueba-cancelacion";
    const app = createApp(undefined, servicios);
    const cancelar = () => request(app).post("/reservas/reserva-1/cancelar")
      .set("x-gateway-secret", "secreto-prueba-cancelacion");

    try {
      const resultado = await cancelar().expect(200);
      expect(resultado.body).toEqual({
        mensaje: "Reserva cancelada correctamente.",
        reservaId: "reserva-1",
        estado: "cancelada",
        penalizacion: 50,
        cuposLiberados: 2,
        cancelacionTardia: true
      });
      const repeticion = await cancelar().expect(409);
      expect(repeticion.body.codigo).toBe("estado_reserva_invalido");
      expect(reservasCrud.cancelarReserva).toHaveBeenCalledTimes(1);
      expect(rutas.actualizarCupos.mock.calls).toEqual([["ruta-1", 1], ["ruta-1", 1]]);
    } finally {
      if (secretoAnterior === undefined) delete process.env.GATEWAY_INTERNAL_SECRET;
      else process.env.GATEWAY_INTERNAL_SECRET = secretoAnterior;
    }
  });

  test("genera un UUID nuevo y devuelve una vez cada cupo", async () => {
    const { rutas, reservasCrud, servicios } = crearEscenario({ ruta: ruta(90) });

    const resultado = await servicios.cancelarReserva("reserva-1");

    const [id, penalizacion, idOperacion] = reservasCrud.cancelarReserva.mock.calls[0];
    expect(id).toBe("reserva-1");
    expect(penalizacion).toBe(0);
    expect(idOperacion).toMatch(UUID);
    expect(idOperacion).not.toBe(idOperacionCreacion);
    cuentasDeCupos(resultado, idOperacion);
    expect(rutas.actualizarCupos).toHaveBeenCalledTimes(2);
    expect(rutas.actualizarCupos).toHaveBeenNthCalledWith(1, "ruta-1", 1);
    expect(rutas.actualizarCupos).toHaveBeenNthCalledWith(2, "ruta-1", 1);
  });

  test("cancela una reserva pendiente sin devolver cupos que no se descontaron", async () => {
    const { rutas, reservasCrud, servicios } = crearEscenario({
      reserva: reserva({ estado: "pendiente" }),
      ruta: ruta(90)
    });
    await expect(servicios.cancelarReserva("reserva-1")).resolves.toMatchObject({
      estado: "cancelada", cuposLiberados: 0
    });
    expect(reservasCrud.cancelarReserva).toHaveBeenCalledTimes(1);
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();
  });

  test("respeta cero cupos descontados del CRUD aunque la reserva estuviera confirmada", async () => {
    const { rutas, servicios } = crearEscenario({
      reservasCrud: {
        cancelarReserva: jest.fn(async () => reserva({ estado: "cancelada", cuposDescontados: 0 }))
      }
    });
    await expect(servicios.cancelarReserva("reserva-1")).resolves.toMatchObject({ cuposLiberados: 0 });
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();
  });

  test("agrupa cancelaciones concurrentes en una sola escritura y devolución", async () => {
    const { rutas, reservasCrud, servicios } = crearEscenario();

    const [primera, segunda] = await Promise.all([
      servicios.cancelarReserva("reserva-1"),
      servicios.cancelarReserva("reserva-1")
    ]);

    expect(segunda).toEqual(primera);
    expect(reservasCrud.cancelarReserva).toHaveBeenCalledTimes(1);
    expect(rutas.actualizarCupos).toHaveBeenCalledTimes(2);
  });

  test("reintenta solo los cupos pendientes tras un rechazo definitivo", async () => {
    let fallos = 1;
    const { rutas, reservasCrud, servicios } = crearEscenario({
      rutas: {
        actualizarCupos: jest.fn(async () => {
          if (rutas.actualizarCupos.mock.calls.length === 2 && fallos > 0) {
            fallos -= 1;
            throw new GatewayError(409, "request", {
              codigo: "ruta_cerrada",
              mensaje: "La ruta no acepta la devolución."
            });
          }
          return { cuposDisponibles: 2, estado: "abierta" };
        })
      }
    });

    await expect(servicios.cancelarReserva("reserva-1")).rejects.toMatchObject({
      status: 503,
      codigo: "compensacion_fallida",
      detalle: {
        cuposDevueltos: 1,
        cuposNoDevueltos: 1
      }
    });

    const resultado = await servicios.cancelarReserva("reserva-1");

    expect(resultado.cuposLiberados).toBe(2);
    expect(reservasCrud.cancelarReserva).toHaveBeenCalledTimes(1);
    expect(rutas.actualizarCupos).toHaveBeenCalledTimes(3);
  });

  test("no reintenta un cupo cuyo resultado quedó incierto", async () => {
    const { rutas, reservasCrud, servicios } = crearEscenario({
      rutas: {
        actualizarCupos: jest.fn(async () => {
          if (rutas.actualizarCupos.mock.calls.length === 2) {
            throw new GatewayError(503, "request", undefined, "timeout");
          }
          return { cuposDisponibles: 2, estado: "abierta" };
        })
      }
    });

    await expect(servicios.cancelarReserva("reserva-1")).rejects.toMatchObject({
      status: 503,
      codigo: "compensacion_fallida",
      detalle: {
        cuposDevueltos: 1,
        cuposNoDevueltos: 1,
        resultadoIncierto: true
      }
    });

    await expect(servicios.cancelarReserva("reserva-1")).rejects.toMatchObject({
      status: 503,
      codigo: "compensacion_fallida",
      detalle: { resultadoIncierto: true }
    });

    expect(reservasCrud.cancelarReserva).toHaveBeenCalledTimes(1);
    expect(rutas.actualizarCupos).toHaveBeenCalledTimes(2);
  });

  test("conserva el UUID y el progreso cuando el CRUD queda pendiente", async () => {
    let idOperacion;
    let pendiente = true;
    const { rutas, reservasCrud, servicios } = crearEscenario();
    reservasCrud.cancelarReserva.mockImplementation(async (id, penalizacion, operacion) => {
      idOperacion = operacion;
      if (pendiente) {
        throw new ErrorNegocio(
          503,
          "operacion_pendiente_conciliacion",
          "Resultado pendiente.",
          { idOperacion }
        );
      }
      return {
        ...reserva({ id, penalizacion, estado: "cancelada" }),
        idOperacion: operacion
      };
    });

    await expect(servicios.cancelarReserva("reserva-1")).rejects.toMatchObject({
      codigo: "operacion_pendiente_conciliacion",
      detalle: { idOperacion: expect.stringMatching(UUID) }
    });
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();

    pendiente = false;
    const resultado = await servicios.cancelarReserva("reserva-1");

    expect(resultado.cuposLiberados).toBe(2);
    expect(reservasCrud.cancelarReserva).toHaveBeenCalledTimes(2);
    expect(reservasCrud.cancelarReserva.mock.calls[1][2]).toBe(idOperacion);
    expect(rutas.actualizarCupos).toHaveBeenCalledTimes(2);
  });

  test("recupera una cancelación persistida antes de continuar las devoluciones", async () => {
    let idOperacion;
    const { estado, rutas, reservasCrud, servicios } = crearEscenario();
    reservasCrud.cancelarReserva.mockImplementation(async (id, penalizacion, operacion) => {
      idOperacion = operacion;
      estado.reserva = {
        ...estado.reserva,
        estado: "cancelada",
        penalizacion
      };
      throw new ErrorNegocio(
        503,
        "operacion_pendiente_conciliacion",
        "Resultado pendiente.",
        { idOperacion }
      );
    });

    await expect(servicios.cancelarReserva("reserva-1")).rejects.toMatchObject({
      codigo: "operacion_pendiente_conciliacion"
    });
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();

    reservasCrud.cancelarReserva.mockImplementation(async (_id, _penalizacion, operacion) => {
      expect(operacion).toBe(idOperacion);
      return estado.reserva;
    });

    const resultado = await servicios.cancelarReserva("reserva-1");

    expect(resultado.cuposLiberados).toBe(2);
    expect(reservasCrud.cancelarReserva).toHaveBeenCalledTimes(2);
    expect(rutas.actualizarCupos).toHaveBeenCalledTimes(2);
  });

  test("no devuelve cupos si la cancelación falla definitivamente", async () => {
    const { rutas, reservasCrud, servicios } = crearEscenario({
      reservasCrud: {
        cancelarReserva: jest.fn(async () => {
          throw new GatewayError(409, "request", {
            codigo: "conflicto_idempotencia",
            mensaje: "La operación ya existe con datos distintos."
          });
        })
      }
    });

    await expect(servicios.cancelarReserva("reserva-1")).rejects.toMatchObject({
      status: 409,
      codigo: "conflicto_idempotencia"
    });
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();
  });

  test("responde 409 a una nueva cancelación sin devolver cupos de nuevo", async () => {
    const { rutas, reservasCrud, servicios } = crearEscenario();

    await servicios.cancelarReserva("reserva-1");
    rutas.actualizarCupos.mockClear();
    reservasCrud.cancelarReserva.mockClear();

    await expect(servicios.cancelarReserva("reserva-1")).rejects.toMatchObject({
      status: 409,
      codigo: "estado_reserva_invalido"
    });
    expect(reservasCrud.cancelarReserva).not.toHaveBeenCalled();
    expect(rutas.actualizarCupos).not.toHaveBeenCalled();
  });
});

describe("DB14 - replay idempotente del CRUD", () => {
  function crearCliente() {
    const operaciones = new Map();
    let escrituras = 0;
    let actual = reserva({ estado: "confirmada" });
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

  test("repite 200 sin escritura adicional y conserva 409 de conflicto", async () => {
    const { cliente, totalEscrituras } = crearCliente();
    const adaptador = crearAdaptadorReservasCrud(cliente);
    const operacion = "7b0f3d2a-9d47-4c85-83ad-f18f0e68e3e7";

    await expect(adaptador.cancelarReserva("reserva-1", 50, operacion))
      .resolves.toMatchObject({ estado: "cancelada", penalizacion: 50 });
    await expect(adaptador.cancelarReserva("reserva-1", 50, operacion))
      .resolves.toMatchObject({ estado: "cancelada", penalizacion: 50 });
    expect(totalEscrituras()).toBe(1);

    await expect(adaptador.cancelarReserva("reserva-1", 51, operacion))
      .rejects.toMatchObject({ status: 409, codigo: "conflicto_idempotencia" });
    expect(cliente.consultarOperacion).not.toHaveBeenCalled();
    expect(totalEscrituras()).toBe(1);

    await expect(adaptador.cancelarReserva(
      "reserva-1",
      50,
      "0e48f10d-3a4e-4f37-ae8a-4f5c5a3a0d08"
    )).rejects.toMatchObject({ status: 409, codigo: "reserva_ya_cancelada" });
    expect(totalEscrituras()).toBe(1);
  });
});
