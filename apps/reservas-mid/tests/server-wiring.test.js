const { createApp } = require("../dist/app");
const { crearServiciosReservasDesdeEnv } = require("../dist/config/servicios");

jest.mock("../dist/app", () => ({ createApp: jest.fn() }));
jest.mock("../dist/config/servicios", () => ({ crearServiciosReservasDesdeEnv: jest.fn() }));
jest.mock("dotenv", () => ({ config: jest.fn() }));

const keys = ["GATEWAY_URL", "GATEWAY_CLIENT_ID", "GATEWAY_CLIENT_SECRET", "MID_PORT"];
const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
const listen = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  keys.forEach((key) => delete process.env[key]);
  createApp.mockReturnValue({ listen });
});

afterEach(() => {
  for (const key of keys) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

function arrancar() {
  jest.isolateModules(() => require("../dist/server"));
}

test("conecta los servicios reales al arrancar con gateway configurado", () => {
  process.env.GATEWAY_URL = "https://gateway.example.test";
  process.env.GATEWAY_CLIENT_ID = "reservas-mid";
  process.env.GATEWAY_CLIENT_SECRET = "fixture-de-prueba";
  process.env.MID_PORT = "3012";
  const servicios = { reservarCupo: jest.fn(), cancelarReserva: jest.fn() };
  crearServiciosReservasDesdeEnv.mockReturnValue(servicios);

  arrancar();

  expect(crearServiciosReservasDesdeEnv).toHaveBeenCalledTimes(1);
  expect(createApp).toHaveBeenCalledWith(undefined, servicios);
  expect(listen).toHaveBeenCalledWith(3012, expect.any(Function));
});

test("mantiene health disponible en el arranque local sin gateway", () => {
  arrancar();

  expect(crearServiciosReservasDesdeEnv).not.toHaveBeenCalled();
  expect(createApp).toHaveBeenCalledWith(undefined, undefined);
  expect(listen).toHaveBeenCalledWith(3002, expect.any(Function));
});


test("una configuracion parcial falla antes de abrir el puerto", () => {
  process.env.GATEWAY_URL = "https://gateway.example.test";
  crearServiciosReservasDesdeEnv.mockImplementationOnce(() => {
    throw new Error("Configuracion de gateway incompleta.");
  });

  expect(arrancar).toThrow("Configuracion de gateway incompleta.");
  expect(createApp).not.toHaveBeenCalled();
  expect(listen).not.toHaveBeenCalled();
});
