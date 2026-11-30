const { GatewayError } = require("../dist/clients/gateway.client");
const { crearAdaptadorReservasCrud } = require("../dist/clients/reservas-crud.adapter");

const idOperacion = "A5905F07-7868-48E9-8360-8A4EBE308649";
const otroIdOperacion = "B5905F07-7868-48E9-8360-8A4EBE308649";

const datos = {
  ruta_id: "ruta-1",
  pasajero_id: "pasajero-1",
  conductor_id: "conductor-1",
  cupos: 1,
  abordaje: "Campus",
  descenso: "Parque",
  costo: 107.29,
  idOperacion
};

const reserva = {
  ruta_id: "ruta-1",
  pasajero_id: "pasajero-1",
  conductor_id: "conductor-1",
  cupos: 1,
  abordaje: "Campus",
  descenso: "Parque",
  costo: 107.29,
  id: "reserva-1",
  estado: "confirmada",
  penalizacion: 0,
  creado_en: "2026-11-28T12:00:00Z",
  actualizado_en: "2026-11-28T12:00:00Z"
};

function clienteFalso(overrides = {}) {
  return {
    consultarActivas: jest.fn(async () => ({
      data: [],
      pagination: { page: 1, limit: 1, total: 0, totalPages: 0 }
    })),
    confirmarReserva: jest.fn(async () => ({ status: 201, reserva })),
    obtenerReserva: jest.fn(async () => reserva),
    consultarOperacion: jest.fn(async () => reserva),
    cancelarReserva: jest.fn(async () => ({
      ...reserva,
      estado: "cancelada",
      penalizacion: 53.65
    })),
    ...overrides
  };
}

function pendiente(id = idOperacion) {
  return new GatewayError(503, "request", {
    codigo: "operacion_pendiente_conciliacion",
    mensaje: "Resultado pendiente.",
    detalle: { idOperacion: id }
  });
}

describe("DB09 - persistencia de la reserva confirmada", () => {
  test("envía el contrato exacto y conserva el UUID original", async () => {
    const cliente = clienteFalso();
    const adaptador = crearAdaptadorReservasCrud(cliente);

    const creada = await adaptador.crearReserva({ ...datos });

    expect(cliente.confirmarReserva).toHaveBeenCalledWith({ ...datos });
    expect(creada).toMatchObject({
      id: "reserva-1",
      estado: "confirmada",
      idOperacion
    });
  });

  test("acepta un replay 200 idéntico con el estado actual", async () => {
    const cliente = clienteFalso({
      confirmarReserva: jest.fn(async () => ({
        status: 200,
        reserva: { ...reserva, estado: "cancelada" }
      }))
    });
    const adaptador = crearAdaptadorReservasCrud(cliente);

    const creada = await adaptador.crearReserva({ ...datos });

    expect(creada.estado).toBe("cancelada");
    expect(creada.idOperacion).toBe(idOperacion);
    expect(cliente.consultarOperacion).not.toHaveBeenCalled();
  });

  test("rechaza un replay 200 con datos distintos", async () => {
    const cliente = clienteFalso({
      confirmarReserva: jest.fn(async () => ({
        status: 200,
        reserva: { ...reserva, costo: 999.99 }
      }))
    });
    const adaptador = crearAdaptadorReservasCrud(cliente);

    await expect(adaptador.crearReserva({ ...datos })).rejects.toMatchObject({
      status: 409,
      codigo: "conflicto_idempotencia",
      detalle: { idOperacion }
    });
  });

  test("propaga un 409 de escritura sin reconciliar como éxito", async () => {
    const cliente = clienteFalso({
      confirmarReserva: jest.fn(async () => {
        throw new GatewayError(409, "request", {
          codigo: "conflicto_idempotencia",
          mensaje: "UUID ya usado.",
          detalle: { idOperacion }
        });
      })
    });
    const adaptador = crearAdaptadorReservasCrud(cliente);

    await expect(adaptador.crearReserva({ ...datos })).rejects.toMatchObject({
      status: 409,
      codigo: "conflicto_idempotencia"
    });
    expect(cliente.consultarOperacion).not.toHaveBeenCalled();
  });

  test("propaga un 409 de cancelación sin reconciliar como éxito", async () => {
    const cliente = clienteFalso({
      cancelarReserva: jest.fn(async () => {
        throw new GatewayError(409, "request", {
          codigo: "conflicto_idempotencia",
          mensaje: "UUID ya usado.",
          detalle: { idOperacion }
        });
      })
    });
    const adaptador = crearAdaptadorReservasCrud(cliente);

    await expect(
      adaptador.cancelarReserva("reserva-1", 53.65, idOperacion)
    ).rejects.toMatchObject({
      status: 409,
      codigo: "conflicto_idempotencia"
    });
    expect(cliente.consultarOperacion).not.toHaveBeenCalled();
  });

  test("reconcilia con el UUID original aunque el error traiga otro", async () => {
    const cliente = clienteFalso({
      confirmarReserva: jest.fn(async () => {
        throw pendiente(otroIdOperacion);
      })
    });
    const adaptador = crearAdaptadorReservasCrud(cliente);

    const creada = await adaptador.crearReserva({ ...datos });

    expect(cliente.consultarOperacion).toHaveBeenCalledWith(idOperacion);
    expect(creada.idOperacion).toBe(idOperacion);
    expect(creada.estado).toBe("confirmada");
  });

  test("no acepta datos recuperados distintos como persistencia exitosa", async () => {
    const cliente = clienteFalso({
      confirmarReserva: jest.fn(async () => {
        throw pendiente();
      }),
      consultarOperacion: jest.fn(async () => ({ ...reserva, conductor_id: "otro-conductor" }))
    });
    const adaptador = crearAdaptadorReservasCrud(cliente);

    await expect(adaptador.crearReserva({ ...datos })).rejects.toMatchObject({
      status: 409,
      codigo: "conflicto_idempotencia",
      detalle: { idOperacion }
    });
  });

  test("mantiene pendiente la operación si el GET de conciliación devuelve 404", async () => {
    const cliente = clienteFalso({
      confirmarReserva: jest.fn(async () => {
        throw pendiente();
      }),
      consultarOperacion: jest.fn(async () => {
        throw new GatewayError(404, "request", {
          codigo: "operacion_no_encontrada",
          mensaje: "No existe."
        });
      })
    });
    const adaptador = crearAdaptadorReservasCrud(cliente);

    await expect(adaptador.crearReserva({ ...datos })).rejects.toMatchObject({
      status: 503,
      codigo: "operacion_pendiente_conciliacion",
      detalle: { idOperacion }
    });
  });

  test("reconcilia una cancelación ambigua con el UUID y la penalización esperados", async () => {
    const cliente = clienteFalso({
      cancelarReserva: jest.fn(async () => {
        throw pendiente(otroIdOperacion);
      }),
      consultarOperacion: jest.fn(async () => ({
        ...reserva,
        estado: "cancelada",
        penalizacion: 53.65
      }))
    });
    const adaptador = crearAdaptadorReservasCrud(cliente);

    const cancelada = await adaptador.cancelarReserva("reserva-1", 53.65, idOperacion);

    expect(cliente.consultarOperacion).toHaveBeenCalledWith(idOperacion);
    expect(cancelada).toMatchObject({
      estado: "cancelada",
      penalizacion: 53.65,
      idOperacion
    });
  });

  test("no acepta una cancelación recuperada con otra penalización", async () => {
    const cliente = clienteFalso({
      cancelarReserva: jest.fn(async () => {
        throw pendiente();
      }),
      consultarOperacion: jest.fn(async () => ({
        ...reserva,
        estado: "cancelada",
        penalizacion: 1
      }))
    });
    const adaptador = crearAdaptadorReservasCrud(cliente);

    await expect(
      adaptador.cancelarReserva("reserva-1", 53.65, idOperacion)
    ).rejects.toMatchObject({
      status: 409,
      codigo: "conflicto_idempotencia",
      detalle: { idOperacion }
    });
  });
});
