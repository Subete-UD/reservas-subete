const { crearServiciosReservas } = require("../dist/services/reservas.service");
const {
  calcularCostoReserva,
  redondearDivisionHalfUp
} = require("../dist/services/costo-reserva");

function solicitud(overrides = {}) {
  return {
    rutaId: "ruta-1",
    pasajeroId: "pasajero-1",
    cupos: 1,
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
    actualizarCupos: jest.fn(async () => ({ cuposDisponibles: 5, estado: "abierta" }))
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
    reservasCrud
  };
}

describe("DB08 - cálculo del costo de reserva", () => {
  test("aplica HALF_UP exacto al centavo sin depender del punto flotante", () => {
    expect(redondearDivisionHalfUp(20_100n, 200n)).toBe(101n);
    expect(redondearDivisionHalfUp(20_099n, 200n)).toBe(100n);
    expect(calcularCostoReserva({
      precioTotal: 12_000,
      distanciaTramoMetros: 201,
      distanciaTotalMetros: 400_000,
      cuposTotales: 6,
      cupos: 1
    })).toBe(1.01);
    expect(calcularCostoReserva({
      precioTotal: 12_000,
      distanciaTramoMetros: 251,
      distanciaTotalMetros: 500_000,
      cuposTotales: 6,
      cupos: 1
    })).toBe(1);
  });

  test("calcula el costo proporcional de un tramo parcial", () => {
    expect(calcularCostoReserva({
      precioTotal: 12_000,
      distanciaTramoMetros: 5_000,
      distanciaTotalMetros: 10_000,
      cuposTotales: 6,
      cupos: 1
    })).toBe(1000);
  });

  test("mantiene importes grandes sin errores de precisión binaria", () => {
    expect(calcularCostoReserva({
      precioTotal: 999_999,
      distanciaTramoMetros: 1_000,
      distanciaTotalMetros: 1_000,
      cuposTotales: 6,
      cupos: 1
    })).toBe(166_666.5);
  });

  test("devuelve cero cuando el trazado no tiene longitud", () => {
    expect(calcularCostoReserva({
      precioTotal: 12_000,
      distanciaTramoMetros: 0,
      distanciaTotalMetros: 0,
      cuposTotales: 6,
      cupos: 1
    })).toBe(0);
  });

  test("rechaza un tramo mayor que el trazado total", () => {
    expect(() => calcularCostoReserva({
      precioTotal: 12_000,
      distanciaTramoMetros: 2_000,
      distanciaTotalMetros: 1_000,
      cuposTotales: 6,
      cupos: 1
    })).toThrow("La distancia del tramo no puede superar la distancia total.");
  });

  test("integra el costo calculado en la reserva y en el desglose", async () => {
    const { servicios, reservasCrud } = crearEscenario(ruta({ precioTotal: 10_000 }));

    const resultado = await servicios.reservarCupo(solicitud());

    expect(resultado.desgloseCosto.costoCalculado).toBe(1666.67);
    expect(resultado.reserva.costo).toBe(1666.67);
    expect(reservasCrud.crearReserva).toHaveBeenCalledWith(expect.objectContaining({
      costo: 1666.67
    }));
  });
});
