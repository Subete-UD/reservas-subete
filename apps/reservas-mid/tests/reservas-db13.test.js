const express = require("express");
const { once } = require("node:events");
const { crearServiciosReservasDesdeEnv } = require("../dist/config/servicios");
const {
  calcularPenalizacionCancelacion
} = require("../dist/services/costo-reserva");
const { crearServiciosReservas } = require("../dist/services/reservas.service");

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
    creado_en: "2026-12-01T10:00:00Z",
    actualizado_en: "2026-12-01T10:00:00Z",
    idOperacion,
    ...overrides
  };
}

function rutaDesde(minutos, overrides = {}) {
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
    estado: "abierta",
    ...overrides
  };
}

function escenario({ minutos = 59, costo = 100, umbral } = {}) {
  const reservaActual = reserva({ costo });
  const rutas = {
    obtenerRuta: jest.fn(async () => rutaDesde(minutos)),
    actualizarCupos: jest.fn(async () => ({ cuposDisponibles: 2, estado: "abierta" }))
  };
  const reservasCrud = {
    listarActivas: jest.fn(),
    crearReserva: jest.fn(),
    buscarPorId: jest.fn(async () => reservaActual),
    consultarOperacion: jest.fn(),
    cancelarReserva: jest.fn(async (id, penalizacion) => reserva({
      ...reservaActual,
      id,
      estado: "cancelada",
      penalizacion
    }))
  };

  return {
    reservasCrud,
    rutas,
    servicios: crearServiciosReservas({
      rutas,
      reputacion: { obtenerPuntaje: jest.fn() },
      reservasCrud,
      ahora,
      minutosCancelacionTardia: umbral
    })
  };
}

function dependenciasVacias() {
  return {
    rutas: {
      obtenerRuta: jest.fn(),
      actualizarCupos: jest.fn()
    },
    reputacion: { obtenerPuntaje: jest.fn() },
    reservasCrud: {
      listarActivas: jest.fn(),
      crearReserva: jest.fn(),
      buscarPorId: jest.fn(),
      consultarOperacion: jest.fn(),
      cancelarReserva: jest.fn()
    }
  };
}

describe("DB13 - cálculo de penalización", () => {
  test.each([
    [10.01, 5.01],
    [10.03, 5.02],
    [100, 50],
    [1666.67, 833.34],
    [0, 0],
    [99_999_999.99, 50_000_000]
  ])("aplica HALF_UP al centavo para %s COP", (costo, esperado) => {
    expect(calcularPenalizacionCancelacion(costo)).toBe(esperado);
  });

  test.each([-1, Number.NaN, Number.POSITIVE_INFINITY])(
    "rechaza el costo inválido %s",
    (costo) => {
      expect(() => calcularPenalizacionCancelacion(costo))
        .toThrow("número finito no negativo");
    }
  );
});

describe("DB13 - umbral de cancelación tardía", () => {
  test.each([
    [59, true, 50],
    [60, false, 0],
    [61, false, 0]
  ])("con %i minutos restantes aplica %s y %s COP", async (minutos, tardia, penalizacion) => {
    const { servicios, reservasCrud } = escenario({ minutos });

    const resultado = await servicios.cancelarReserva("reserva-1");

    expect(resultado).toMatchObject({
      penalizacion,
      cancelacionTardia: tardia,
      cuposLiberados: 1
    });
    const [reservaId, monto, uuidCancelacion] = reservasCrud.cancelarReserva.mock.calls[0];
    expect(reservaId).toBe("reserva-1");
    expect(monto).toBe(penalizacion);
    expect(uuidCancelacion).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
    expect(uuidCancelacion).not.toBe(idOperacion);
  });

  test("usa el umbral personalizado sin depender de los 60 minutos", async () => {
    const tarde = escenario({ minutos: 29, umbral: 30 });
    const limite = escenario({ minutos: 30, umbral: 30 });

    await expect(tarde.servicios.cancelarReserva("reserva-1")).resolves.toMatchObject({
      penalizacion: 50,
      cancelacionTardia: true
    });
    await expect(limite.servicios.cancelarReserva("reserva-1")).resolves.toMatchObject({
      penalizacion: 0,
      cancelacionTardia: false
    });
  });

  test("rechaza umbrales negativos o fraccionarios", () => {
    expect(() => crearServiciosReservas({
      ...dependenciasVacias(),
      minutosCancelacionTardia: -1
    })).toThrow("minutosCancelacionTardia debe ser un entero no negativo.");
    expect(() => crearServiciosReservas({
      ...dependenciasVacias(),
      minutosCancelacionTardia: 1.5
    })).toThrow("minutosCancelacionTardia debe ser un entero no negativo.");
  });
});

describe("DB13 - configuración desde entorno", () => {
  let servidor;
  let origin;

  const envBase = {
    GATEWAY_CLIENT_ID: "fixture-mid",
    GATEWAY_CLIENT_SECRET: "fixture-secret",
    GATEWAY_TIMEOUT_MS: "1000",
    GATEWAY_READ_RETRIES: "0"
  };

  beforeAll(async () => {
    const gateway = express();
    gateway.use(express.json());
    gateway.post("/token", (_req, res) => {
      res.json({ access_token: "test-access-token", expires_in: 60 });
    });
    gateway.get("/reservas/reserva-1", (_req, res) => {
      res.json(reserva());
    });
    gateway.get("/rutas/ruta-1", (_req, res) => {
      res.json(rutaDesde(45));
    });
    gateway.post("/reservas/reserva-1/cancelaciones", (req, res) => {
      res.json(reserva({ estado: "cancelada", penalizacion: req.body.penalizacion }));
    });
    gateway.patch("/rutas/ruta-1/cupos", (_req, res) => {
      res.json(rutaDesde(45, { cuposDisponibles: 2 }));
    });
    gateway.use((_req, res) => {
      res.status(404).json({ codigo: "no_encontrado", mensaje: "Ruta no simulada." });
    });

    servidor = gateway.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    origin = `http://127.0.0.1:${servidor.address().port}`;
  });

  afterAll(() => new Promise((resolve, reject) => {
    servidor.close((error) => error ? reject(error) : resolve());
  }));

  test("lee CANCELACION_TARDIA_MIN y conserva 60 como valor por defecto", async () => {
    const conUmbral = crearServiciosReservasDesdeEnv({
      ...envBase,
      GATEWAY_URL: origin,
      CANCELACION_TARDIA_MIN: "30"
    }, { ahora });
    const porDefecto = crearServiciosReservasDesdeEnv({
      ...envBase,
      GATEWAY_URL: origin,
      CANCELACION_TARDIA_MIN: ""
    }, { ahora });

    await expect(conUmbral.cancelarReserva("reserva-1")).resolves.toMatchObject({
      penalizacion: 0,
      cancelacionTardia: false
    });
    await expect(porDefecto.cancelarReserva("reserva-1")).resolves.toMatchObject({
      penalizacion: 50,
      cancelacionTardia: true
    });
  });

  test.each(["abc", "-1", "1.5"])(
    "rechaza CANCELACION_TARDIA_MIN=%s",
    (valor) => {
      expect(() => crearServiciosReservasDesdeEnv({
        ...envBase,
        GATEWAY_URL: origin,
        CANCELACION_TARDIA_MIN: valor
      })).toThrow("CANCELACION_TARDIA_MIN");
    }
  );
});
