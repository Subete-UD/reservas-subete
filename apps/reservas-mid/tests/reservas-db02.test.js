const express = require("express");
const { once } = require("node:events");
const { GatewayError } = require("../dist/clients/gateway.client");
const { crearAdaptadorReservasCrud } = require("../dist/clients/reservas-crud.adapter");
const { crearServiciosReservasDesdeEnv } = require("../dist/config/servicios");
const { ErrorNegocio } = require("../dist/errors/errores");
const { crearServiciosReservas } = require("../dist/services/reservas.service");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const idOperacion = "A5905F07-7868-48E9-8360-8A4EBE308649";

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

function reservaDesdeDatos(datos, overrides = {}) {
  return {
    ...datos,
    id: "reserva-1",
    estado: "confirmada",
    penalizacion: 0,
    ...overrides
  };
}

function crudFalso(overrides = {}) {
  return {
    listarActivas: jest.fn().mockResolvedValue([]),
    crearReserva: jest.fn(async (datos) => reservaDesdeDatos(datos)),
    buscarPorId: jest.fn().mockResolvedValue(undefined),
    consultarOperacion: jest.fn().mockResolvedValue(undefined),
    cancelarReserva: jest.fn(async (id, penalizacion) => reservaDesdeDatos({
      ruta_id: "ruta-1",
      pasajero_id: "pasajero-1",
      conductor_id: "conductor-1",
      cupos: 1,
      abordaje: "Campus",
      descenso: "Parque",
      costo: 100,
      idOperacion
    }, { id, estado: "cancelada", penalizacion })),
    ...overrides
  };
}

function rutasFalsas(overrides = {}) {
  return {
    obtenerRuta: jest.fn(async () => ruta(overrides.ruta)),
    actualizarCupos: jest.fn(async () => ({ cuposDisponibles: 5, estado: "abierta" }))
  };
}

describe("DB02 - servicios de reservas con UUID y conductor", () => {
  test("envía UUID y conductor_id al CRUD y solo publica el conductor", async () => {
    let enviado;
    const reservasCrud = crudFalso({
      crearReserva: jest.fn(async (datos) => {
        enviado = datos;
        return reservaDesdeDatos(datos);
      })
    });
    const rutas = rutasFalsas();
    const servicios = crearServiciosReservas({
      rutas,
      reputacion: { obtenerPuntaje: jest.fn(async () => puntaje()) },
      reservasCrud
    });

    const resultado = await servicios.reservarCupo(solicitud());

    expect(enviado.idOperacion).toMatch(UUID);
    expect(enviado.conductor_id).toBe("conductor-1");
    expect(resultado.reserva).toHaveProperty("conductor_id", "conductor-1");
    expect(resultado.reserva).not.toHaveProperty("idOperacion");
    expect(rutas.actualizarCupos).toHaveBeenCalledTimes(1);
  });

  test("no compensa cupos cuando la escritura queda pendiente de conciliación", async () => {
    const reservasCrud = crudFalso({
      crearReserva: jest.fn(async (datos) => {
        throw new ErrorNegocio(
          503,
          "operacion_pendiente_conciliacion",
          "Resultado pendiente.",
          { idOperacion: datos.idOperacion }
        );
      })
    });
    const rutas = rutasFalsas();
    const servicios = crearServiciosReservas({
      rutas,
      reputacion: { obtenerPuntaje: jest.fn(async () => puntaje()) },
      reservasCrud
    });

    await expect(servicios.reservarCupo(solicitud())).rejects.toMatchObject({
      codigo: "operacion_pendiente_conciliacion",
      detalle: { idOperacion: expect.stringMatching(UUID) }
    });
    expect(rutas.actualizarCupos).toHaveBeenCalledTimes(1);
    expect(rutas.actualizarCupos).not.toHaveBeenCalledWith("ruta-1", 1);
  });

  test("genera un UUID nuevo al cancelar sin reutilizar el de la creación", async () => {
    const reserva = reservaDesdeDatos({
      ruta_id: "ruta-1",
      pasajero_id: "pasajero-1",
      conductor_id: "conductor-1",
      cupos: 1,
      abordaje: "Campus",
      descenso: "Parque",
      costo: 100,
      idOperacion
    });
    const reservasCrud = crudFalso({
      buscarPorId: jest.fn(async () => reserva),
      cancelarReserva: jest.fn(async () => ({ ...reserva, estado: "cancelada", penalizacion: 50 }))
    });
    const servicios = crearServiciosReservas({
      rutas: rutasFalsas({ ruta: { salida: new Date(Date.now() - 3_600_000).toISOString() } }),
      reputacion: { obtenerPuntaje: jest.fn(async () => puntaje()) },
      reservasCrud
    });

    const resultado = await servicios.cancelarReserva("reserva-1");

    const uuidCancelacion = reservasCrud.cancelarReserva.mock.calls[0][2];
    expect(reservasCrud.cancelarReserva).toHaveBeenCalledWith(
      "reserva-1",
      50,
      expect.stringMatching(UUID)
    );
    expect(uuidCancelacion).not.toBe(idOperacion);
    expect(resultado.penalizacion).toBe(50);
  });
});

describe("DB02 - adaptador del cliente CRUD", () => {
  const datosCrud = {
    ruta_id: "ruta-1",
    pasajero_id: "pasajero-1",
    conductor_id: "conductor-1",
    cupos: 1,
    abordaje: "Campus",
    descenso: "Parque",
    costo: 107.29
  };
  const reservaCrud = {
    ...datosCrud,
    id: "reserva-1",
    estado: "confirmada",
    penalizacion: 0,
    creado_en: "2026-11-28T12:00:00Z",
    actualizado_en: "2026-11-28T12:00:00Z"
  };
  const pagina = {
    data: [reservaCrud],
    pagination: { page: 1, limit: 1, total: 1, totalPages: 1 }
  };

  function clienteFalso(overrides = {}) {
    return {
      consultarActivas: jest.fn(async () => pagina),
      confirmarReserva: jest.fn(async () => ({ status: 201, reserva: reservaCrud })),
      obtenerReserva: jest.fn(async () => reservaCrud),
      consultarOperacion: jest.fn(async () => reservaCrud),
      cancelarReserva: jest.fn(async () => ({ ...reservaCrud, estado: "cancelada" })),
      ...overrides
    };
  }

  test("traduce la página de activas al puerto del servicio", async () => {
    const cliente = clienteFalso();
    const adaptador = crearAdaptadorReservasCrud(cliente);

    const activas = await adaptador.listarActivas({ usuarioId: "pasajero-1", rutaId: "ruta-1" });

    expect(cliente.consultarActivas).toHaveBeenCalledWith("pasajero-1", "ruta-1");
    expect(activas[0].conductor_id).toBe("conductor-1");
  });

  test("envía conductor_id e idOperacion en la confirmación", async () => {
    const cliente = clienteFalso();
    const adaptador = crearAdaptadorReservasCrud(cliente);

    const reserva = await adaptador.crearReserva({ ...datosCrud, idOperacion });

    expect(cliente.confirmarReserva).toHaveBeenCalledWith({ ...datosCrud, idOperacion });
    expect(reserva.idOperacion).toBe(idOperacion);
  });

  test("reconcilia una confirmación ambigua con el estado actual", async () => {
    const cliente = clienteFalso({
      confirmarReserva: jest.fn(async () => {
        throw new GatewayError(503, "request", {
          codigo: "operacion_pendiente_conciliacion",
          mensaje: "Resultado pendiente.",
          detalle: { idOperacion }
        });
      }),
      consultarOperacion: jest.fn(async () => ({ ...reservaCrud, estado: "cancelada" }))
    });
    const adaptador = crearAdaptadorReservasCrud(cliente);

    const reserva = await adaptador.crearReserva({ ...datosCrud, idOperacion });

    expect(cliente.consultarOperacion).toHaveBeenCalledWith(idOperacion);
    expect(reserva.estado).toBe("cancelada");
  });

  test("marca pendiente si la operación ambigua no puede recuperarse", async () => {
    const cliente = clienteFalso({
      confirmarReserva: jest.fn(async () => {
        throw new GatewayError(503, "request", {
          codigo: "operacion_pendiente_conciliacion",
          mensaje: "Resultado pendiente.",
          detalle: { idOperacion }
        });
      }),
      consultarOperacion: jest.fn(async () => {
        throw new GatewayError(404, "request", {
          codigo: "operacion_no_encontrada",
          mensaje: "No existe."
        });
      })
    });
    const adaptador = crearAdaptadorReservasCrud(cliente);

    await expect(adaptador.crearReserva({ ...datosCrud, idOperacion })).rejects.toMatchObject({
      codigo: "operacion_pendiente_conciliacion",
      detalle: { idOperacion }
    });
  });

  test("traduce un 404 de búsqueda a inexistencia local", async () => {
    const cliente = clienteFalso({
      obtenerReserva: jest.fn(async () => {
        throw new GatewayError(404, "request");
      })
    });
    const adaptador = crearAdaptadorReservasCrud(cliente);

    await expect(adaptador.buscarPorId("reserva-1")).resolves.toBeUndefined();
  });

  test("no confirma una cancelación ambigua mediante el GET de confirmaciones", async () => {
    const cliente = clienteFalso({
      cancelarReserva: jest.fn(async () => {
        throw new GatewayError(503, "request", {
          codigo: "operacion_pendiente_conciliacion",
          mensaje: "Resultado pendiente.",
          detalle: { idOperacion }
        });
      })
    });
    const adaptador = crearAdaptadorReservasCrud(cliente);

    await expect(adaptador.cancelarReserva("reserva-1", 10, idOperacion)).rejects.toMatchObject({
      codigo: "operacion_pendiente_conciliacion",
      detalle: { idOperacion }
    });
    expect(cliente.consultarOperacion).not.toHaveBeenCalled();
  });
});

describe("DB02 - fábrica según configuración del gateway", () => {
  let servidor;
  let origin;
  let solicitudes;

  function rutaGateway() {
    return {
      ...ruta(),
      id: "ruta-gateway",
      conductorId: "conductor-gateway"
    };
  }

  beforeAll(async () => {
    const gateway = express();
    gateway.use(express.json());
    gateway.post("/token", (_req, res) => {
      res.json({ access_token: "test-access-token", expires_in: 60 });
    });
    gateway.use((req, res) => {
      solicitudes.push({
        path: req.path,
        query: req.query,
        method: req.method,
        body: req.body,
        authorization: req.get("authorization")
      });
      if (req.path === "/rutas/ruta-gateway" && req.method === "GET") {
        res.json(rutaGateway());
      } else if (req.path === "/perfiles/pasajero-gateway/puntaje") {
        res.json(puntaje());
      } else if (req.path === "/reservas" && req.method === "GET") {
        res.json({
          data: [],
          pagination: { page: 1, limit: 1, total: 0, totalPages: 0 }
        });
      } else if (req.path === "/rutas/ruta-gateway/cupos") {
        res.json({ ...rutaGateway(), cuposDisponibles: 5, estado: "abierta" });
      } else if (req.path === "/reservas/confirmadas") {
        res.status(201).json({
          ...req.body,
          id: "reserva-gateway",
          estado: "confirmada",
          penalizacion: 0,
          creado_en: "2026-11-28T12:00:00Z",
          actualizado_en: "2026-11-28T12:00:00Z"
        });
      } else {
        res.status(404).json({ codigo: "no_encontrado", mensaje: "Ruta no simulada." });
      }
    });
    servidor = gateway.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    origin = `http://127.0.0.1:${servidor.address().port}`;
  });

  afterAll(() => new Promise((resolve, reject) => {
    servidor.close((error) => error ? reject(error) : resolve());
  }));

  beforeEach(() => {
    solicitudes = [];
  });

  test("usa un mismo gateway para rutas, reputación y CRUD propio", async () => {
    const servicios = crearServiciosReservasDesdeEnv({
      GATEWAY_URL: origin,
      GATEWAY_CLIENT_ID: "fixture-mid",
      GATEWAY_CLIENT_SECRET: "fixture-client-secret",
      GATEWAY_TIMEOUT_MS: "1000",
      GATEWAY_READ_RETRIES: "1"
    });

    const resultado = await servicios.reservarCupo(solicitud({
      rutaId: "ruta-gateway",
      pasajeroId: "pasajero-gateway"
    }));

    expect(resultado.reserva).toMatchObject({ id: "reserva-gateway", estado: "confirmada" });
    const rutas = solicitudes.map(({ path }) => path);
    expect(rutas).toEqual(expect.arrayContaining([
      "/rutas/ruta-gateway",
      "/perfiles/pasajero-gateway/puntaje",
      "/reservas",
      "/rutas/ruta-gateway/cupos",
      "/reservas/confirmadas"
    ]));
    expect(solicitudes.every(({ authorization }) => authorization === "Bearer test-access-token")).toBe(true);
    const confirmacion = solicitudes.find(({ path }) => path === "/reservas/confirmadas");
    expect(confirmacion.body).toMatchObject({ conductor_id: "conductor-gateway" });
    expect(confirmacion.body.idOperacion).toMatch(UUID);
  });

  test("sin configuración de gateway no recurre al simulador", () => {
    expect(() => crearServiciosReservasDesdeEnv({})).toThrow("configuración del gateway");
  });
});
