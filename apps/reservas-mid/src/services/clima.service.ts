import { createGatewayClientFromEnv } from "../clients/gateway.client";
import { createOpenMeteoClientFromEnv } from "../clients/open-meteo.client";
import { createReservasCrudClient } from "../clients/reservas-crud.client";
import { createRutasClient } from "../clients/rutas.client";

type Reservas = Pick<ReturnType<typeof createReservasCrudClient>, "obtenerReserva">;
type Rutas = Pick<ReturnType<typeof createRutasClient>, "obtenerRuta">;
type OpenMeteo = Pick<ReturnType<typeof createOpenMeteoClientFromEnv>, "forecast">;

export function crearConsultaClima(reservas: Reservas, rutas: Rutas, clima: OpenMeteo) {
  return async (reservaId: string) => {
    const reserva = await reservas.obtenerReserva(reservaId);
    const ruta = await rutas.obtenerRuta(reserva.ruta_id);
    const [longitud, latitud] = ruta.origen.punto.coordinates;
    const pronostico = await clima.forecast({ longitud, latitud, salida: ruta.salida });
    return { reservaId: reserva.id, salida: ruta.salida, ...pronostico };
  };
}

export type ConsultaClima = ReturnType<typeof crearConsultaClima>;

export function crearConsultaClimaDesdeEntorno(env: NodeJS.ProcessEnv = process.env): ConsultaClima {
  const gateway = createGatewayClientFromEnv(env);
  return crearConsultaClima(
    createReservasCrudClient(gateway),
    createRutasClient(gateway),
    createOpenMeteoClientFromEnv(env)
  );
}
