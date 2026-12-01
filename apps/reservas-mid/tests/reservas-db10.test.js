const { GatewayError } = require("../dist/clients/gateway.client");
const { ErrorNegocio } = require("../dist/errors/errores");
const { crearServiciosReservas } = require("../dist/services/reservas.service");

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

function actualizacion(cuposDisponibles) {
  return { cuposDisponibles, estado: "abierta" };
}

function errorGuardado() {
  return new GatewayError(409, "request", {
    codigo: "conflicto_dependencia",
    mensaje: "La dependencia rechazó la operación.",
    detalle: {}
  });
}

function crearEscenario(overrides = {}) {
  const rutas = {
    obtenerRuta: jest.fn(async () => ruta()),
    actualizarCupos: jest.fn(async () => actualizacion(5)),
    ...overrides.rutas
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
  const servicios = crearServiciosReservas({
    rutas,
    reputacion: { obtenerPuntaje: jest.fn(async () => puntaje()) },
    reservasCrud
  });
  return { servicios, rutas, reservasCrud };
}

async function capturarError(promesa) {
  try {
    await promesa;
  } catch (error) {
    return error;
  }
  throw new Error("Se esperaba que la operación fallara.");
}

describe("DB10 - compensación ante fallo de guardado", () => {
  test("devuelve exactamente los cupos descontados y conserva el error de guardado", async () => {
    const error = errorGuardado();
    const actualizarCupos = jest.fn()
      .mockResolvedValueOnce(actualizacion(5))
      .mockResolvedValueOnce(actualizacion(4))
      .mockResolvedValueOnce(actualizacion(5))
      .mockResolvedValueOnce(actualizacion(6));
    const { servicios } = crearEscenario({
      rutas: { actualizarCupos },
      reservasCrud: {
        crearReserva: jest.fn(async () => {
          throw error;
        })
      }
    });

    await expect(servicios.reservarCupo(solicitud({ cupos: 2 }))).rejects.toBe(error);

    expect(actualizarCupos.mock.calls).toEqual([
      ["ruta-1", -1],
      ["ruta-1", -1],
      ["ruta-1", 1],
      ["ruta-1", 1]
    ]);
  });

  test("compensa solo el descuento confirmado si falla un cupo posterior", async () => {
    const sinCupos = new GatewayError(409, "request", {
      codigo: "sin_cupos",
      mensaje: "No hay cupos disponibles.",
      detalle: { disponibles: 0 }
    });
    const actualizarCupos = jest.fn()
      .mockResolvedValueOnce(actualizacion(5))
      .mockRejectedValueOnce(sinCupos)
      .mockResolvedValueOnce(actualizacion(6));
    const { servicios, reservasCrud } = crearEscenario({
      rutas: { actualizarCupos }
    });

    await expect(servicios.reservarCupo(solicitud({ cupos: 2 }))).rejects.toBe(sinCupos);

    expect(actualizarCupos.mock.calls).toEqual([
      ["ruta-1", -1],
      ["ruta-1", -1],
      ["ruta-1", 1]
    ]);
    expect(reservasCrud.crearReserva).not.toHaveBeenCalled();
  });

  test("no devuelve cupos cuando la escritura queda pendiente de conciliación", async () => {
    let idOperacion;
    const actualizarCupos = jest.fn(async () => actualizacion(5));
    const { servicios } = crearEscenario({
      rutas: { actualizarCupos },
      reservasCrud: {
        crearReserva: jest.fn(async (datos) => {
          idOperacion = datos.idOperacion;
          throw new ErrorNegocio(
            503,
            "operacion_pendiente_conciliacion",
            "Resultado pendiente.",
            { idOperacion: datos.idOperacion }
          );
        })
      }
    });

    const error = await capturarError(servicios.reservarCupo(solicitud({ cupos: 2 })));

    expect(error).toMatchObject({
      status: 503,
      codigo: "operacion_pendiente_conciliacion",
      detalle: { idOperacion }
    });
    expect(actualizarCupos.mock.calls).toEqual([
      ["ruta-1", -1],
      ["ruta-1", -1]
    ]);
  });

  test("informa la devolución parcial sin ocultar los cupos no confirmados", async () => {
    const error = errorGuardado();
    const cuposExcedidos = new GatewayError(409, "request", {
      codigo: "cupos_excedidos",
      mensaje: "La devolución supera los cupos totales.",
      detalle: {}
    });
    let idOperacion;
    const actualizarCupos = jest.fn()
      .mockResolvedValueOnce(actualizacion(5))
      .mockResolvedValueOnce(actualizacion(4))
      .mockRejectedValueOnce(cuposExcedidos)
      .mockResolvedValueOnce(actualizacion(5));
    const { servicios } = crearEscenario({
      rutas: { actualizarCupos },
      reservasCrud: {
        crearReserva: jest.fn(async (datos) => {
          idOperacion = datos.idOperacion;
          throw error;
        })
      }
    });

    const capturado = await capturarError(servicios.reservarCupo(solicitud({ cupos: 2 })));

    expect(capturado).toMatchObject({
      status: 503,
      codigo: "compensacion_fallida",
      detalle: {
        idOperacion,
        cuposDevueltos: 1,
        cuposNoDevueltos: 1
      }
    });
    expect(capturado.detalle).not.toHaveProperty("resultadoIncierto");
    expect(actualizarCupos.mock.calls).toEqual([
      ["ruta-1", -1],
      ["ruta-1", -1],
      ["ruta-1", 1],
      ["ruta-1", 1]
    ]);
  });

  test("continúa la compensación tras un resultado ambiguo sin reintentar el mismo cupo", async () => {
    const error = errorGuardado();
    const ambiguo = new GatewayError(503, "request", undefined, "transport");
    let idOperacion;
    const actualizarCupos = jest.fn()
      .mockResolvedValueOnce(actualizacion(5))
      .mockResolvedValueOnce(actualizacion(4))
      .mockRejectedValueOnce(ambiguo)
      .mockResolvedValueOnce(actualizacion(5));
    const { servicios } = crearEscenario({
      rutas: { actualizarCupos },
      reservasCrud: {
        crearReserva: jest.fn(async (datos) => {
          idOperacion = datos.idOperacion;
          throw error;
        })
      }
    });

    const capturado = await capturarError(servicios.reservarCupo(solicitud({ cupos: 2 })));

    expect(capturado).toMatchObject({
      status: 503,
      codigo: "compensacion_fallida",
      message: "No fue posible confirmar la devolución de todos los cupos descontados.",
      detalle: {
        idOperacion,
        cuposDevueltos: 1,
        cuposNoDevueltos: 1,
        resultadoIncierto: true
      }
    });
    expect(actualizarCupos.mock.calls).toEqual([
      ["ruta-1", -1],
      ["ruta-1", -1],
      ["ruta-1", 1],
      ["ruta-1", 1]
    ]);
  });
});
