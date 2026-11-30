const { crearServiciosReservas } = require("../dist/services/reservas.service");
const {
  distanciaEntreCoordenadasMetros,
  distanciaTrazadoMetros,
  metrosAKilometros
} = require("../dist/services/distancia-tramo");

function solicitud(overrides = {}) {
  return {
    rutaId: "ruta-1",
    pasajeroId: "pasajero-1",
    cupos: 2,
    abordaje: "Origen",
    descenso: "Destino",
    ...overrides
  };
}

function ruta(overrides = {}) {
  return {
    id: "ruta-1",
    conductorId: "conductor-1",
    origen: { nombre: "Origen", punto: { type: "Point", coordinates: [-74.07, 4.6] } },
    destino: { nombre: "Destino", punto: { type: "Point", coordinates: [-74.07, 4.65] } },
    trazado: { type: "LineString", coordinates: [[-74.07, 4.6], [-74.07, 4.65]] },
    salida: new Date(Date.now() + 86_400_000).toISOString(),
    cuposTotales: 6,
    cuposDisponibles: 6,
    precioTotal: 12_000,
    estado: "abierta",
    ...overrides
  };
}

function crearEscenario(rutaSimulada = ruta()) {
  const rutas = {
    obtenerRuta: jest.fn(async () => rutaSimulada),
    actualizarCupos: jest.fn(async () => ({ cuposDisponibles: 4, estado: "abierta" }))
  };
  const reputacion = {
    obtenerPuntaje: jest.fn(async () => ({
      puntaje: 4.5,
      insignia: "confiable",
      viajesCompletados: 10,
      tasaCancelacion: 0.1,
      totalCalificaciones: 10
    }))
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
    cancelarReserva: jest.fn()
  };

  return {
    servicios: crearServiciosReservas({ rutas, reputacion, reservasCrud }),
    rutas,
    reservasCrud
  };
}

describe("DB07 - distancia del tramo y costo proporcional", () => {
  test("mide el trazado con Haversine y lo expone en kilómetros", () => {
    const coordenadas = [[-74.07, 4.6], [-74.07, 4.65]];

    expect(distanciaEntreCoordenadasMetros(coordenadas[0], coordenadas[1]))
      .toBeCloseTo(5559.746, 2);
    expect(metrosAKilometros(distanciaTrazadoMetros(coordenadas))).toBe(5.56);
  });

  test("suma varios segmentos del LineString", () => {
    const distanciaDirecta = distanciaTrazadoMetros([[-74.07, 4.6], [-74.07, 4.65]]);
    const distanciaPorTramos = distanciaTrazadoMetros([
      [-74.07, 4.6],
      [-74.07, 4.625],
      [-74.07, 4.65]
    ]);
    const distanciaConDesvio = distanciaTrazadoMetros([
      [-74.07, 4.6],
      [-74.06, 4.625],
      [-74.07, 4.65]
    ]);

    expect(distanciaPorTramos).toBeCloseTo(distanciaDirecta, 6);
    expect(distanciaConDesvio).toBeGreaterThan(distanciaDirecta);
  });

  test("usa el trazado completo y calcula el costo con la fórmula acordada", async () => {
    const { servicios, reservasCrud } = crearEscenario();

    const resultado = await servicios.reservarCupo(solicitud());

    expect(resultado.desgloseCosto).toEqual({
      precioTotalRuta: 12_000,
      distanciaTramo: 5.56,
      distanciaTotal: 5.56,
      cuposTotales: 6,
      cuposReservados: 2,
      costoCalculado: 4000,
      metodoDistancia: "longitud_trazado_completo"
    });
    expect(reservasCrud.crearReserva).toHaveBeenCalledWith(expect.objectContaining({
      costo: 4000
    }));
  });

  test("redondea el costo a dos decimales", async () => {
    const { servicios } = crearEscenario(ruta({ precioTotal: 10_000 }));

    const resultado = await servicios.reservarCupo(solicitud({ cupos: 1 }));

    expect(resultado.desgloseCosto.costoCalculado).toBe(1666.67);
  });

  test("evita dividir por cero cuando el trazado no tiene longitud", async () => {
    const { servicios } = crearEscenario(ruta({
      trazado: { type: "LineString", coordinates: [[-74.07, 4.6], [-74.07, 4.6]] }
    }));

    const resultado = await servicios.reservarCupo(solicitud());

    expect(resultado.desgloseCosto).toMatchObject({
      distanciaTramo: 0,
      distanciaTotal: 0,
      costoCalculado: 0,
      metodoDistancia: "trazado_sin_longitud"
    });
    expect(Number.isNaN(resultado.desgloseCosto.costoCalculado)).toBe(false);
  });
});
